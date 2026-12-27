"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { createCaptureId } from "../../lib/captureId";
import { getProject, projectDetail } from "../../lib/dashboard";
import {
  attentionItems,
  currentUserId,
  people,
  projects,
  timelineItems,
  workspaceDate,
  workspaceTime,
} from "../../lib/dashboardData";
import { conflictPairs, settleAcknowledgments } from "../../lib/dashboardInsights";
import { mergeExternalEvents, type MergeResult, type SyncProvider } from "../../lib/calendarSync";
import type { DashboardPreview } from "../../lib/dashboardPreview";
import { workspaceTasks } from "../../lib/taskData";
import {
  attentionToTask,
  conflictItems,
  isOverdue,
  relinkDeadlines,
} from "../../lib/tasks";
import type { AttentionItem, ItemDetail, Person, Project, TimelineItem } from "../../types/dashboard";
import type { Task, TaskStatus } from "../../types/tasks";
import { useLocale } from "./LocaleProvider";

type Notice = {
  message: string;
  undoId?: string;
  restore?: { id: string; status: TaskStatus };
};

/** The event form currently open (rendered by WorkspaceOverlays). */
export type EventFormState = { event?: TimelineItem; date: string } | null;

/** Extra options when saving an event: invitations to send once it is saved. */
export interface SaveEventOptions {
  inviteEmails?: string[];
  /** Connected calendar that should create the event and send the invites; omit to send an .ics by e-mail. */
  inviteProvider?: SyncProvider;
}

interface WorkspaceContextValue {
  preview: DashboardPreview;
  firstUse: boolean;
  /** ONE session user for the calendar: attendees, overlaps and "my" deadlines. */
  sessionUserId: string;
  items: AttentionItem[];
  completedIds: ReadonlySet<string>;
  tasks: Task[];
  activeProjects: Project[];
  workspacePeople: Person[];
  /** The live event list (same list as `schedule`; edits, additions and merges show up everywhere). */
  schedule: TimelineItem[];
  events: TimelineItem[];
  /** Ids of events that overlap another meeting of the session user. */
  conflictIds: ReadonlySet<string>;
  eventForm: EventFormState;
  openEventForm: (event?: TimelineItem, date?: string) => void;
  closeEventForm: () => void;
  saveEvent: (event: TimelineItem, options?: SaveEventOptions) => void;
  deleteEvent: (id: string) => void;
  /** Merges events pulled from Google / Outlook into the calendar. */
  mergeEvents: (incoming: TimelineItem[]) => MergeResult;
  /** Shows a message in the toast area. */
  announce: (message: string) => void;
  unresolvedCount: number;
  captureRef: RefObject<HTMLInputElement | null>;
  capture: (title: string, projectId?: string) => void;
  focusCapture: () => void;
  detail: ItemDetail | null;
  openDetail: (detail: ItemDetail) => void;
  closeDetail: () => void;
  openProject: (id: string) => void;
  isDone: (id: string) => boolean;
  toggleItem: (id: string) => Promise<void>;
  notice: Notice | null;
  undoNotice: () => void;
  dismissNotice: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

// "14:00–15:00", or "10:15 (no end time)" so an assumed length is never presented as a real one.
function spanText(
  event: TimelineItem,
  t: (key: "no end time") => string,
) {
  return event.endTime
    ? `${event.time}–${event.endTime}`
    : `${event.time} (${t("no end time")})`;
}

export function WorkspaceProvider({
  preview,
  children,
}: {
  preview: DashboardPreview;
  children: ReactNode;
}) {
  const { locale, t, formatDate } = useLocale();
  const [workspaceItems, setWorkspaceItems] = useState<
    Record<DashboardPreview, AttentionItem[]>
  >({ populated: attentionItems, empty: [] });
  const [workspaceEvents, setWorkspaceEvents] = useState<
    Record<DashboardPreview, TimelineItem[]>
  >({ populated: timelineItems, empty: [] });
  // Deadline moves caused by editing a linked event (layered over the sample tasks and Overview items).
  const [taskEdits, setTaskEdits] = useState<Record<string, Partial<Task>>>({});
  const [eventForm, setEventForm] = useState<EventFormState>(null);
  const [workspaceCompleted, setWorkspaceCompleted] = useState<
    Record<DashboardPreview, ReadonlySet<string>>
  >({ populated: new Set(), empty: new Set() });
  const [taskStatuses, setTaskStatuses] = useState<Record<string, TaskStatus>>(
    {},
  );
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const captureRef = useRef<HTMLInputElement>(null);
  const resolvingIds = useRef(new Set<string>());

  const firstUse = preview === "empty";
  const sessionUserId = currentUserId;
  const rawItems = workspaceItems[preview];
  const completedIds = workspaceCompleted[preview];
  const schedule = workspaceEvents[preview];
  const events = schedule;
  const activeProjects = firstUse ? [] : projects;
  const workspacePeople = firstUse ? [] : people;

  // Calendar warnings are derived from the CURRENT events (same overlap rule as the Calendar view), so they
  // appear, change and disappear as events are added, moved or deleted. Everything else is stored as before.
  const pairs = useMemo(
    () => conflictPairs(events, sessionUserId),
    [events, sessionUserId],
  );
  const conflictIds = useMemo(
    () => new Set(pairs.flatMap(({ first, second }) => [first.id, second.id])),
    [pairs],
  );
  const items = useMemo(
    () => [
      ...rawItems.filter((item) => item.kind !== "calendar"),
      ...conflictItems(pairs, sessionUserId, {
        title: (first, second) => t("{first} overlaps {second}", { first, second }),
        description: (first, second, assumedEnd) =>
          `${formatDate(first.date, { weekday: "long" })}: ${spanText(first, t)} / ${spanText(second, t)}. ${t(
            assumedEnd
              ? "A meeting without an end time is counted as one hour."
              : "Decide which meeting to move before confirming attendance.",
          )}`,
      }),
    ],
    [rawItems, pairs, sessionUserId, t, formatDate],
  );
  const unresolvedCount = items.filter((item) => !completedIds.has(item.id)).length;

  const tasks = useMemo(
    () => [
      ...items
        .filter((item) => item.kind !== "calendar")
        .map((item) => ({
          ...attentionToTask(item, completedIds.has(item.id), currentUserId, workspaceDate),
          ...taskEdits[item.id],
        })),
      ...(firstUse
        ? []
        : workspaceTasks.map((task) => ({
            ...task,
            ...taskEdits[task.id],
            status: taskStatuses[task.id] ?? task.status,
          }))),
    ],
    [items, completedIds, firstUse, taskStatuses, taskEdits],
  );

  const closeDetail = useCallback(() => setDetail(null), []);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 7000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  function focusCapture() {
    captureRef.current?.focus();
  }

  function openProject(id: string) {
    const project = getProject(id);
    if (project) setDetail(projectDetail(project, locale));
  }

  function isDone(id: string) {
    if (items.some((item) => item.id === id)) return completedIds.has(id);
    const status = tasks.find((task) => task.id === id)?.status;
    return status === "completed" || status === "cancelled";
  }

  function setTaskStatus(id: string, status: TaskStatus) {
    setTaskStatuses((previous) => ({ ...previous, [id]: status }));
  }

  function toggleSeedTask(id: string) {
    const task = tasks.find((entry) => entry.id === id);
    if (!task) return;
    const previous = task.status;
    const wasDone = previous === "completed" || previous === "cancelled";
    setTaskStatus(id, wasDone ? "open" : "completed");
    setNotice({
      message: wasDone ? "Item reopened." : "Item resolved.",
      restore: { id, status: previous },
    });
  }

  async function toggleItem(id: string) {
    if (id.startsWith("conflict:")) {
      // Derived calendar warning: only its resolved flag is stored.
      const wasDone = completedIds.has(id);
      setWorkspaceCompleted((previous) => {
        const next = new Set(previous[preview]);
        if (wasDone) next.delete(id);
        else next.add(id);
        return { ...previous, [preview]: next };
      });
      setNotice({
        message: wasDone ? "Item reopened." : "Item resolved.",
        undoId: id,
      });
      return;
    }
    if (!items.some((item) => item.id === id)) {
      toggleSeedTask(id);
      return;
    }
    if (resolvingIds.current.has(id)) return;
    resolvingIds.current.add(id);
    const active = document.activeElement;
    const list = active?.closest(".attention-panel");
    const controls = list
      ? Array.from(
          list.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
        )
      : [];
    const focusIndex = controls.findIndex((control) => control === active);
    const wasComplete = completedIds.has(id);
    const row = document.querySelector<HTMLElement>(
      `[data-motion-id="${CSS.escape(id)}"]`,
    );
    const exit =
      row && !wasComplete
        ? row.animate(
            [
              { opacity: 1, transform: "translateX(0) scale(1)" },
              { opacity: 0, transform: "translateX(8px) scale(.985)" },
            ],
            {
              duration: 145,
              easing: "cubic-bezier(.4, 0, 1, 1)",
              fill: "forwards",
            },
          )
        : null;
    if (exit) await exit.finished.catch(() => undefined);
    flushSync(() =>
      setWorkspaceCompleted((previous) => {
        const next = new Set(previous[preview]);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return { ...previous, [preview]: next };
      }),
    );
    setNotice({
      message: wasComplete ? "Item reopened." : "Item resolved.",
      undoId: id,
    });
    requestAnimationFrame(() => {
      exit?.cancel();
      resolvingIds.current.delete(id);
      if (document.activeElement !== document.body) return;
      const remaining = list?.querySelectorAll<HTMLInputElement>(
        'input[type="checkbox"]',
      );
      const next =
        remaining?.[Math.min(focusIndex, remaining.length - 1)] ??
        list?.querySelector<HTMLButtonElement>(".filter-row button");
      if (next?.isConnected) next.focus();
      else document.querySelector<HTMLElement>("#main-content h1")?.focus();
    });
  }

  function capture(title: string, projectId?: string) {
    const item: AttentionItem = {
      id: createCaptureId(),
      title,
      kind: "capture",
      label: "Just captured",
      description: "Captured for review.",
      projectId,
      assigneeId: firstUse ? "" : currentUserId,
      priority: "normal",
    };
    setWorkspaceItems((previous) => ({
      ...previous,
      [preview]: [item, ...previous[preview]],
    }));
    setNotice({ message: "Captured for this session." });
  }

  // Every change to the event list goes through here. An acknowledged ("resolved") overlap belongs to ONE
  // continuous overlap: when two meetings stop overlapping its acknowledgment is dropped, so the warning
  // returns if they clash again later.
  function commitEvents(next: TimelineItem[]) {
    setWorkspaceEvents((previous) => ({ ...previous, [preview]: next }));
    setWorkspaceCompleted((previous) => ({
      ...previous,
      [preview]: settleAcknowledgments(previous[preview], conflictPairs(next, sessionUserId)),
    }));
  }

  function openEventForm(event?: TimelineItem, date?: string) {
    setDetail(null);
    setEventForm({ event, date: date ?? event?.date ?? workspaceDate });
  }

  function saveEvent(event: TimelineItem, options?: SaveEventOptions) {
    const isNew = !event.id;
    const saved = { ...event, id: isNew ? `event-${createCaptureId()}` : event.id };
    commitEvents(
      [...events.filter((item) => item.id !== saved.id), saved].sort((a, b) =>
        `${a.date}${a.time ?? ""}`.localeCompare(`${b.date}${b.time ?? ""}`),
      ),
    );
    // When an event moves, tasks linked to it with an offset move with it.
    let message = isNew ? "Event added." : "Event updated.";
    const changes = isNew ? [] : relinkDeadlines(tasks, saved);
    if (changes.length > 0) {
      setTaskEdits((previous) => {
        const next = { ...previous };
        for (const change of changes)
          next[change.id] = {
            ...next[change.id],
            dueDate: change.dueDate,
            dueTime: change.dueTime,
          };
        return next;
      });
      setWorkspaceItems((previous) => ({
        ...previous,
        [preview]: previous[preview].map((item) => {
          const change = changes.find((entry) => entry.id === item.id);
          return change ? { ...item, dueDate: change.dueDate } : item;
        }),
      }));
      // Warn only when a task BECOMES overdue because of the move (not if it already was).
      const nowOverdue = changes.some((change) => {
        const before = tasks.find((entry) => entry.id === change.id);
        if (!before) return false;
        const after = { ...before, dueDate: change.dueDate, dueTime: change.dueTime };
        return (
          !isOverdue(before, workspaceDate, workspaceTime) &&
          isOverdue(after, workspaceDate, workspaceTime)
        );
      });
      message = nowOverdue
        ? "Calendar changed – a linked task is now overdue."
        : "Event updated. Linked task deadlines were recalculated.";
    }
    setEventForm(null);
    setNotice({ message });
    if (options?.inviteEmails?.length) void sendInvites(saved, options);
  }

  // Invitations go out AFTER the event is saved, so a failing mail server never loses the event.
  async function sendInvites(saved: TimelineItem, options: SaveEventOptions) {
    const { calendarSyncApi } = await import("../../lib/calendarSyncApi");
    const { toInviteRequest } = await import("../../lib/calendarSync");
    try {
      const result = await calendarSyncApi.invite(
        sessionUserId,
        toInviteRequest(saved, options.inviteEmails ?? [], { provider: options.inviteProvider }),
      );
      if (result.externalId && result.method !== "email") {
        // The event now also exists in the organizer's calendar: remember the link so a later pull
        // recognises it instead of importing a duplicate.
        setWorkspaceEvents((previous) => ({
          ...previous,
          [preview]: previous[preview].map((item) =>
            item.id === saved.id
              ? { ...item, source: result.method as SyncProvider, externalId: result.externalId ?? undefined }
              : item,
          ),
        }));
      }
      setNotice({
        message:
          result.warnings.length > 0
            ? `Invitations sent by e-mail. ${result.warnings[0]}`
            : result.method === "email"
              ? "Invitations sent by e-mail."
              : "Invitations sent from your calendar.",
      });
    } catch (error) {
      setNotice({
        message: error instanceof Error ? error.message : "Invitations could not be sent.",
      });
    }
  }

  function deleteEvent(id: string) {
    commitEvents(events.filter((item) => item.id !== id));
    // Linked tasks are kept with their current deadline; the event link and offset are removed.
    const linked = tasks.filter((task) => task.eventId === id);
    if (linked.length > 0)
      setTaskEdits((previous) => {
        const next = { ...previous };
        for (const task of linked)
          next[task.id] = { ...next[task.id], eventId: undefined, offset: undefined };
        return next;
      });
    setEventForm(null);
    setNotice({
      message:
        linked.length > 0
          ? "Event deleted. Linked tasks keep their deadlines."
          : "Event deleted.",
    });
  }

  function mergeEvents(incoming: TimelineItem[]): MergeResult {
    const result = mergeExternalEvents(events, incoming, firstUse ? "" : sessionUserId);
    if (result.added + result.updated > 0) commitEvents(result.events);
    return result;
  }

  function undoNotice() {
    if (notice?.restore) setTaskStatus(notice.restore.id, notice.restore.status);
    else if (notice?.undoId) void toggleItem(notice.undoId);
    setNotice(null);
  }

  return (
    <WorkspaceContext.Provider
      value={{
        preview,
        firstUse,
        sessionUserId,
        items,
        completedIds,
        tasks,
        activeProjects,
        workspacePeople,
        schedule,
        events,
        conflictIds,
        eventForm,
        openEventForm,
        closeEventForm: () => setEventForm(null),
        saveEvent,
        deleteEvent,
        mergeEvents,
        announce: (message) => setNotice({ message }),
        unresolvedCount,
        captureRef,
        capture,
        focusCapture,
        detail,
        openDetail: setDetail,
        closeDetail,
        openProject,
        isDone,
        toggleItem,
        notice,
        undoNotice,
        dismissNotice: () => setNotice(null),
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("useWorkspace requires a WorkspaceProvider.");
  return context;
}
