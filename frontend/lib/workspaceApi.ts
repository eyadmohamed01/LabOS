import type { AttentionKind, Person, TimelineItem } from "../types/dashboard";
import type { Task } from "../types/tasks";

export type ApiClient = (path: string, init?: RequestInit) => Promise<Response>;

export interface WorkspaceAccess {
  id: string;
  name: string;
  timezone: string;
  personId: string;
  role: "owner" | "editor" | "viewer";
}

interface OverviewAttention {
  source: { kind: "task" | "calendar-conflict"; id: string };
  kind: AttentionKind;
  title: string;
  description: string;
  projectId?: string;
  ownerId?: string;
  priority?: Task["priority"];
  dueDate?: string;
  waitingSince?: string;
  conflict?: { events: [{ title: string }, { title: string }]; assumedEnd: boolean };
}

interface TimelineRow extends Omit<TimelineItem, "id"> {
  source: { kind: "task" | "calendar-event"; id: string };
}

export interface OverviewProjection {
  workspaceId: string;
  timezone: string;
  asOf: string;
  attention: { items: OverviewAttention[] };
  timeline: { items: TimelineRow[]; nextDeadline: TimelineRow | null; todayCount: number | null };
  metrics: {
    openTasks: number | null;
    deadlinesNext7Days: number | null;
    openByPriority: Record<"high" | "normal" | "low", number> | null;
    openByAssignee: { ownerId: string; count: number }[] | null;
  };
  activeProjects: {
    items: {
      id: string;
      code: string;
      name: string;
      description: string;
      discipline: string;
      status: "on-track" | "needs-attention";
      phase: string;
      nextMilestone: { title: string } | null;
      dueDate: string | null;
      memberIds: string[];
      openTasks: number | null;
      overdueTasks: number | null;
    }[];
    total: number | null;
  };
}

export interface WorkspaceData {
  access: WorkspaceAccess;
  overview: OverviewProjection;
  tasks: Task[];
  events: TimelineItem[];
  people: Person[];
}

function compactRecord<T>(row: T): T {
  return Object.fromEntries(
    Object.entries(row as Record<string, unknown>).filter(([, value]) => value !== null),
  ) as T;
}

export async function execute<T>(api: ApiClient, path: string, init?: RequestInit): Promise<T> {
  const response = await api(path, { ...init, cache: "no-store" });
  if (!response.ok) {
    const message = response.status === 403 ? "You cannot edit this workspace."
      : response.status === 404 ? "This workspace record is no longer available."
      : response.status === 422 ? "Check the selected dates and related records."
      : response.status === 409 ? "This record changed. Refresh the workspace and try again."
      : "Could not save or load workspace data. Try again.";
    throw new Error(message);
  }
  return response.status === 204 ? undefined as T : await response.json() as T;
}

export function endpoint(workspaceId: string, tail: string) {
  return "/api/workspaces/" + encodeURIComponent(workspaceId) + "/" + tail;
}

export function jsonWrite(method: "POST" | "PUT" | "PATCH", body: object): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

export async function readWorkspace(api: ApiClient, access: WorkspaceAccess): Promise<WorkspaceData> {
  const root = (tail: string) => endpoint(access.id, tail);
  const [overview, tasks, events, people] = await Promise.all([
    execute<OverviewProjection>(api, root("overview")),
    execute<Task[]>(api, root("tasks")),
    execute<TimelineItem[]>(api, root("events")),
    execute<Pick<Person, "id" | "name" | "initials">[]>(api, root("people")),
  ]);
  if (overview.workspaceId !== access.id) throw new Error("The workspace response did not match the request.");
  return {
    access, overview, tasks: tasks.map(compactRecord), events: events.map(compactRecord),
    people: people.map((person) => ({ ...person, role: "Member", tone: "violet" })),
  };
}

export function workspaceClock(asOf: string, timezone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const part = Object.fromEntries(formatter.formatToParts(new Date(asOf)).map((item) => [item.type, item.value]));
  return { date: [part.year, part.month, part.day].join("-"), time: part.hour + ":" + part.minute };
}

export function taskPayload(task: Task) {
  const { id, createdById, createdDate, source, ...fields } = task;
  return fields;
}
