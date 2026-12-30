// Pure helpers for calendar sync (pull / merge / invite). No React, no fetch, no clock:
// the node:test runner loads this file directly. Network calls live in lib/calendarSyncApi.ts.

import type { CalendarSource, TimelineItem } from "../types/dashboard";

/** Providers the backend can connect today. iCloud is deliberately not listed (see backend README). */
export type SyncProvider = Exclude<CalendarSource, "local">;

export const syncProviders: { id: SyncProvider; label: string }[] = [
  { id: "google", label: "Google Calendar" },
  { id: "outlook", label: "Outlook" },
];

const GOOGLE_DOMAINS = new Set(["gmail.com", "googlemail.com"]);
const OUTLOOK_DOMAINS = new Set([
  "outlook.com",
  "outlook.de",
  "hotmail.com",
  "hotmail.de",
  "live.com",
  "live.de",
  "msn.com",
]);
const ICLOUD_DOMAINS = new Set(["icloud.com", "me.com", "mac.com"]);

export type ProviderGuess = SyncProvider | "icloud" | "unknown";

/**
 * Quick guess from the e-mail domain, used to preselect a provider before the person signs in.
 * It is only a hint: company and university addresses (name@uni.de) can sit on Google Workspace or
 * Microsoft 365, which only the backend can tell (MX lookup, see backend `detect_provider`).
 */
export function guessProvider(email: string): ProviderGuess {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  if (GOOGLE_DOMAINS.has(domain)) return "google";
  if (OUTLOOK_DOMAINS.has(domain)) return "outlook";
  if (ICLOUD_DOMAINS.has(domain)) return "icloud";
  return "unknown";
}

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

export interface MergeResult {
  events: TimelineItem[];
  added: number;
  updated: number;
  unchanged: number;
}

const sortKey = (event: TimelineItem) => `${event.date}${event.time ?? ""}`;

const FIELDS = ["title", "kind", "date", "time", "endTime", "location", "description"] as const;

/**
 * Merges events pulled from an external calendar into the local list.
 *
 * Rules (all visible to the person in the merge summary):
 * - An incoming event matches a local one by (source, externalId). It is never matched by title or time,
 *   so two different meetings at the same hour are never merged by accident.
 * - Matched events take the external title / date / time / place / description (the external calendar is the
 *   source of truth for events that live there). LabOS-only fields (project, LabOS attendees) are kept.
 * - New events are added with `me` as attendee, so overlaps with the person's other meetings are detected.
 * - Local events with no externalId are never touched, and nothing is deleted. A meeting deleted on the
 *   other side stays here until the person deletes it (deletions are not synced in this version).
 */
export function mergeExternalEvents(
  local: readonly TimelineItem[],
  incoming: readonly TimelineItem[],
  me: string,
): MergeResult {
  const events = [...local];
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  for (const next of incoming) {
    if (!next.externalId || !next.source) continue;
    const index = events.findIndex(
      (event) => event.source === next.source && event.externalId === next.externalId,
    );
    if (index === -1) {
      events.push({
        ...next,
        // A stable local id derived from the external one: the same event always maps to the same id.
        id: next.id || `ext-${next.source}-${next.externalId}`,
        attendeeIds: next.attendeeIds.length > 0 ? next.attendeeIds : me ? [me] : [],
      });
      added++;
      continue;
    }
    const current = events[index];
    const emails = (next.attendeeEmails ?? []).join(",");
    const changed =
      FIELDS.some((field) => (current[field] ?? "") !== (next[field] ?? "")) ||
      (current.attendeeEmails ?? []).join(",") !== emails;
    if (!changed) {
      unchanged++;
      continue;
    }
    events[index] = {
      ...current,
      title: next.title,
      kind: next.kind,
      date: next.date,
      time: next.time,
      endTime: next.endTime,
      location: next.location,
      description: next.description,
      attendeeEmails: next.attendeeEmails,
    };
    updated++;
  }
  events.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  return { events, added, updated, unchanged };
}

/** The body the backend expects for POST /api/calendar-sync/invites (snake_case on the wire). */
export interface InviteRequest {
  title: string;
  date: string;
  start_time?: string;
  end_time?: string;
  location?: string;
  description?: string;
  attendee_emails: string[];
  organizer_email?: string;
  /** Push into the organizer's connected calendar too (Google / Outlook), not just e-mail the .ics. */
  provider?: SyncProvider;
  uid?: string;
  /** The meeting already exists in `provider`: update it there instead of creating another one. */
  external_id?: string;
}

export function toInviteRequest(
  event: Pick<TimelineItem, "id" | "title" | "date" | "time" | "endTime" | "location" | "description" | "source" | "externalId">,
  attendeeEmails: readonly string[],
  options: { organizerEmail?: string; provider?: SyncProvider } = {},
): InviteRequest {
  const origin = event.externalId && event.source !== "local" ? event.source : undefined;
  return {
    title: event.title,
    date: event.date,
    start_time: event.time,
    end_time: event.endTime,
    location: event.location,
    description: event.description,
    attendee_emails: attendeeEmails.map((email) => email.trim()).filter(isEmail),
    organizer_email: options.organizerEmail,
    provider: origin ?? options.provider,
    external_id: origin ? event.externalId : undefined,
    uid: event.id || undefined,
  };
}

/** Splits free text ("a@x.de, b@y.com; c@z.org") into unique, valid addresses. */
export function parseEmails(text: string): { valid: string[]; invalid: string[] } {
  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const item = raw.trim();
    if (!item) continue;
    if (!isEmail(item)) invalid.push(item);
    else if (!seen.has(item.toLowerCase())) {
      seen.add(item.toLowerCase());
      valid.push(item);
    }
  }
  return { valid, invalid };
}
