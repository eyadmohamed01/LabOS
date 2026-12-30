import assert from "node:assert/strict";
import test from "node:test";
import {
  guessProvider,
  mergeExternalEvents,
  parseEmails,
  toInviteRequest,
} from "../lib/calendarSync.ts";

const local = (over = {}) => ({
  id: "event-1",
  title: "Lab meeting",
  kind: "meeting",
  date: "2026-11-20",
  time: "10:00",
  endTime: "11:00",
  description: "",
  attendeeIds: ["elena"],
  ...over,
});
const remote = (over = {}) => ({
  id: "",
  title: "Dentist",
  kind: "meeting",
  date: "2026-11-20",
  time: "10:30",
  endTime: "11:30",
  description: "",
  attendeeIds: [],
  source: "google",
  externalId: "g-1",
  ...over,
});

test("provider guess from the e-mail domain; unknown for company or university domains", () => {
  assert.equal(guessProvider("a@gmail.com"), "google");
  assert.equal(guessProvider("A@Hotmail.com"), "outlook");
  assert.equal(guessProvider("a@icloud.com"), "icloud");
  assert.equal(guessProvider("a@uni-example.de"), "unknown");
  assert.equal(guessProvider("not an email"), "unknown");
});

test("merge adds new external events with the session user as attendee", () => {
  const result = mergeExternalEvents([local()], [remote()], "elena");
  assert.deepEqual([result.added, result.updated, result.unchanged], [1, 0, 0]);
  assert.equal(result.events.length, 2);
  const added = result.events.find((e) => e.externalId === "g-1");
  assert.deepEqual(added.attendeeIds, ["elena"]);
  assert.equal(added.id, "ext-google-g-1"); // never an empty id: an empty id means "new event" in the form
  assert.equal(new Set(result.events.map((e) => e.id)).size, result.events.length);
});

test("merging the same pull twice changes nothing (no duplicates)", () => {
  const once = mergeExternalEvents([local()], [remote()], "elena");
  const twice = mergeExternalEvents(once.events, [remote()], "elena");
  assert.deepEqual([twice.added, twice.updated, twice.unchanged], [0, 0, 1]);
  assert.equal(twice.events.length, 2);
});

test("a moved external event is updated but keeps LabOS-only fields", () => {
  const first = mergeExternalEvents([], [remote()], "elena").events;
  const edited = first.map((e) => ({ ...e, projectId: "atlas", attendeeIds: ["elena", "leo"] }));
  const result = mergeExternalEvents(edited, [remote({ time: "15:00", endTime: "16:00" })], "elena");
  assert.equal(result.updated, 1);
  const event = result.events[0];
  assert.equal(event.time, "15:00");
  assert.equal(event.projectId, "atlas");
  assert.deepEqual(event.attendeeIds, ["elena", "leo"]);
});

test("same title and time but another id or source is NOT merged", () => {
  const a = remote({ externalId: "g-1" });
  const b = remote({ externalId: "g-2" });
  const c = remote({ externalId: "g-1", source: "outlook" });
  assert.equal(mergeExternalEvents([], [a, b, c], "elena").events.length, 3);
});

test("local-only events are never changed or removed by a pull", () => {
  const events = [local(), local({ id: "event-2", title: "Other" })];
  const result = mergeExternalEvents(events, [], "elena");
  assert.deepEqual(result.events.map((e) => e.id), ["event-1", "event-2"]);
});

test("invite payload keeps only valid, trimmed addresses", () => {
  const body = toInviteRequest(local(), [" a@x.de ", "broken", "b@y.com"], { provider: "google" });
  assert.deepEqual(body.attendee_emails, ["a@x.de", "b@y.com"]);
  assert.equal(body.start_time, "10:00");
  assert.equal(body.provider, "google");
});

test("free-text address lists are split, de-duplicated and validated", () => {
  const parsed = parseEmails("a@x.de, b@y.com; A@x.de nope");
  assert.deepEqual(parsed.valid, ["a@x.de", "b@y.com"]);
  assert.deepEqual(parsed.invalid, ["nope"]);
});

test("an imported meeting is sent as an update of the same provider event", async () => {
  const { toInviteRequest } = await import("../lib/calendarSync.ts");
  const event = { id: "ext-google-g1", title: "A", date: "2026-11-20", source: "google", externalId: "g1" };
  const request = toInviteRequest(event, ["a@x.de"], {});
  assert.deepEqual([request.provider, request.external_id], ["google", "g1"]);
  assert.equal(toInviteRequest({ ...event, source: undefined, externalId: undefined }, ["a@x.de"]).external_id, undefined);
});
