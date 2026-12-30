"use client";

import { useRef, useState, type FormEvent } from "react";
import type { Person, TimelineItem } from "../../types/dashboard";
import { useCalendarSync } from "../../hooks/useCalendarSync";
import { parseEmails, type SyncProvider } from "../../lib/calendarSync";
import type { SaveEventOptions } from "../providers/WorkspaceProvider";
import { Dialog } from "../ui/Dialog";
import { useLocale } from "../providers/LocaleProvider";

type Kind = TimelineItem["kind"];
const kinds: { id: Kind; label: "Meeting" | "Deadline" | "Milestone" }[] = [
  { id: "meeting", label: "Meeting" },
  { id: "deadline", label: "Deadline" },
  { id: "milestone", label: "Milestone" },
];

/** Add / edit / delete one calendar event. A new event has id "" and the caller assigns it. */
export function EventDialog({
  event,
  defaultDate,
  me,
  people,
  projects,
  onSave,
  onDelete,
  onClose,
}: {
  event?: TimelineItem;
  defaultDate: string;
  /** Session user. New events include them as an attendee, so overlaps with their other meetings are caught. */
  me: string;
  people: Person[];
  projects: { id: string; name: string }[];
  onSave: (event: TimelineItem, options?: SaveEventOptions) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const titleRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(event?.title ?? "");
  const [kind, setKind] = useState<Kind>(event?.kind ?? "meeting");
  const [date, setDate] = useState(event?.date ?? defaultDate);
  const [allDay, setAllDay] = useState(event ? !event.time : false);
  const [time, setTime] = useState(event?.time ?? "09:00");
  // An end time is optional: editing an event that has none must leave it empty (only new events get a default).
  const [endTime, setEndTime] = useState(event ? (event.endTime ?? "") : "10:00");
  const [location, setLocation] = useState(event?.location ?? "");
  const [projectId, setProjectId] = useState(event?.projectId ?? "");
  const [attendeeIds, setAttendeeIds] = useState<string[]>(
    event?.attendeeIds ?? (people.some((person) => person.id === me) ? [me] : []),
  );
  const [description, setDescription] = useState(event?.description ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Invitations: addresses typed here are mailed (or created in a connected calendar) when the event is saved.
  const { status, connected } = useCalendarSync();
  const [inviteText, setInviteText] = useState((event?.attendeeEmails ?? []).join(", "));
  const [sendInvites, setSendInvites] = useState(!event);
  const [via, setVia] = useState<"auto" | "email" | SyncProvider>("auto");
  const invitees = parseEmails(inviteText);
  const canEmail = !!status?.email_invites_configured;
  // The attendee's calendar never matters (an .ics e-mail works for all of them). Only the organizer's does:
  // when one of their calendars is connected it is used automatically, otherwise the e-mail invitation is sent.
  // A meeting that already lives in a provider is only updated there; any other route would duplicate it.
  const origin = event?.externalId && event.source !== "local" ? event.source : undefined;
  const route: "email" | SyncProvider =
    origin ?? (via === "auto" ? (connected[0]?.id ?? "email") : via);
  const cannotSend = origin
    ? !connected.some((provider) => provider.id === origin)
    : route === "email" && !canEmail;
  const external = event?.source && event.source !== "local";

  const badRange = !allDay && !!endTime && endTime <= time;

  function toggleAttendee(id: string) {
    setAttendeeIds((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    );
  }

  function submit(submitEvent: FormEvent) {
    submitEvent.preventDefault();
    if (!title.trim() || !date || badRange || invitees.invalid.length > 0) return;
    const sending = sendInvites && invitees.valid.length > 0 && !cannotSend;
    onSave({
      id: event?.id ?? "",
      title: title.trim(),
      kind,
      date,
      time: allDay ? undefined : time,
      endTime: allDay || !endTime ? undefined : endTime,
      location: location.trim() || undefined,
      projectId: projectId || undefined,
      description: description.trim(),
      attendeeIds,
      source: event?.source,
      externalId: event?.externalId,
      attendeeEmails: invitees.valid.length > 0 ? invitees.valid : undefined,
    }, sending
      ? { inviteEmails: invitees.valid, inviteProvider: route === "email" ? undefined : route }
      : undefined);
  }

  return (
    <Dialog
      className="task-dialog"
      title={t(event ? "Edit event" : "Add event")}
      eyebrow={t("Event")}
      onClose={onClose}
      initialFocus={titleRef}
    >
      <form className="task-form" onSubmit={submit}>
        <label className="field field-wide">
          <span>{t("Title")}</span>
          <input
            ref={titleRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={240}
            required
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span>{t("Type")}</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            {kinds.map(({ id, label }) => (
              <option key={id} value={id}>
                {t(label)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("Date")}</span>
          <input type="date" value={date} required onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="field field-check field-wide">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          <span>{t("All day")}</span>
        </label>
        {!allDay && (
          <>
            <label className="field">
              <span>{t("Start time")}</span>
              <input type="time" value={time} required onChange={(e) => setTime(e.target.value)} />
            </label>
            <label className="field">
              <span>{t("End time")}</span>
              <input
                type="time"
                value={endTime}
                aria-invalid={badRange}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </label>
            {badRange && (
              <p className="field-error field-wide" role="alert">
                {t("The end time must be after the start time.")}
              </p>
            )}
            {!endTime && !badRange && (
              <p className="field-hint field-wide">
                {t(
                  "Without an end time, the meeting is shown and checked for overlaps as one hour.",
                )}
              </p>
            )}
          </>
        )}
        <label className="field">
          <span>{t("Location")}</span>
          <input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={160} />
        </label>
        <label className="field">
          <span>{t("Project")}</span>
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">{t("No project")}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field field-wide">
          <span>{t("Description")}</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            maxLength={2000}
          />
        </label>
        {people.length > 0 && (
          <fieldset className="field field-wide attendee-list">
            <legend>{t("Attendees")}</legend>
            {people.map((person) => (
              <label key={person.id}>
                <input
                  type="checkbox"
                  checked={attendeeIds.includes(person.id)}
                  onChange={() => toggleAttendee(person.id)}
                />
                {person.name}
              </label>
            ))}
          </fieldset>
        )}
        {external && (
          <p className="field-hint field-wide">
            {t("This event comes from {calendar}. Changes made here are replaced the next time you merge it.", {
              calendar: event?.source === "google" ? "Google Calendar" : "Outlook",
            })}
          </p>
        )}
        <label className="field field-wide">
          <span>{t("Invite by e-mail")}</span>
          <input
            value={inviteText}
            onChange={(e) => setInviteText(e.target.value)}
            placeholder="name@example.com, other@example.org"
            aria-invalid={invitees.invalid.length > 0}
            autoComplete="off"
          />
        </label>
        {invitees.invalid.length > 0 && (
          <p className="field-error field-wide" role="alert">
            {t("Not a valid e-mail address: {list}", { list: invitees.invalid.join(", ") })}
          </p>
        )}
        {invitees.valid.length > 0 && (
          <>
            <label className="field field-check field-wide">
              <input
                type="checkbox"
                checked={sendInvites}
                onChange={(e) => setSendInvites(e.target.checked)}
              />
              <span>{t("Send invitations when saving")}</span>
            </label>
            {sendInvites && !origin && connected.length > 0 && (
              <label className="field field-wide">
                <span>{t("Send from")}</span>
                <select value={via} onChange={(e) => setVia(e.target.value as typeof via)}>
                  <option value="auto">
                    {t("Automatic ({name})", {
                      name: connected[0] ? connected[0].label : t("E-mail invitation"),
                    })}
                  </option>
                  {connected.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.label}
                    </option>
                  ))}
                  {canEmail && <option value="email">{t("E-mail invitation")}</option>}
                </select>
              </label>
            )}
            {sendInvites && cannotSend && (
              <p className="field-hint field-wide">
                {t("Connect your calendar or set up outgoing e-mail to send invitations. The event is still saved.")}
              </p>
            )}
            {sendInvites && !cannotSend && (
              <p className="field-hint field-wide">
                {t("Invitations work with Google, Outlook and Apple calendars alike.")}
              </p>
            )}
          </>
        )}
        <div className="dialog-actions field-wide">
          {event ? (
            <button
              type="button"
              className="button button-danger"
              onClick={() => (confirmDelete ? onDelete(event.id) : setConfirmDelete(true))}
            >
              {t(confirmDelete ? "Confirm delete" : "Delete event")}
            </button>
          ) : (
            <span />
          )}
          <span className="dialog-actions-right">
            <button type="button" className="button" onClick={onClose}>
              {t("Cancel")}
            </button>
            <button
              type="submit"
              className="button button-primary"
              disabled={!title.trim() || !date || badRange || invitees.invalid.length > 0}
            >
              {t(event ? "Save changes" : "Add event")}
            </button>
          </span>
        </div>
      </form>
    </Dialog>
  );
}
