export type Section =
  | "overview"
  | "projects"
  | "tasks"
  | "calendar"
  | "people"
  | "decisions"
  | "documents";
export type Tone = "violet" | "sage" | "blue" | "amber";

export interface Person {
  id: string;
  name: string;
  initials: string;
  role: string;
  tone: Tone;
}

export interface Project {
  id: string;
  code: string;
  name: string;
  description: string;
  discipline: string;
  status: "On track" | "Needs attention";
  phase: string;
  nextMilestone: string;
  dueDate: string;
  memberIds: string[];
  tone: Tone;
}

export type AttentionKind = "overdue" | "follow-up" | "calendar" | "capture";

export interface AttentionItem {
  id: string;
  title: string;
  kind: AttentionKind;
  label: string;
  description: string;
  projectId?: string;
  assigneeId: string;
  priority: "high" | "normal" | "low";
  dueDate?: string;
}

/** Where an event came from. Events created in LabOS are "local". */
export type CalendarSource = "local" | "google" | "outlook";

export interface TimelineItem {
  id: string;
  title: string;
  kind: "meeting" | "deadline" | "milestone";
  date: string;
  time?: string;
  endTime?: string;
  location?: string;
  projectId?: string;
  description: string;
  attendeeIds: string[];
  /** Calendar sync: the external calendar this event is linked to (pulled from it or pushed to it). */
  source?: CalendarSource;
  /** Id of the event in the external calendar; with `source` it identifies the event for merges. */
  externalId?: string;
  /** Attendees that are not LabOS members (only their e-mail is known). Used for invites. */
  attendeeEmails?: string[];
}

export interface ItemDetail {
  title: string;
  eyebrow: string;
  description: string;
  projectId?: string;
  facts: { label: string; value: string }[];
  attentionId?: string;
  /** Set for calendar events so the detail dialog can offer "Edit". */
  eventId?: string;
}
