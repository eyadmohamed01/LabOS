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
} from "react";
import { flushSync } from "react-dom";
import { createCaptureId } from "../../lib/captureId";
import { getProject, projectDetail } from "../../lib/dashboard";
import {
  attentionItems,
  currentUserId,
  emptyWorkspaceUser,
  people,
  projects,
  timelineItems,
  workspaceDate,
  workspaceTime,
} from "../../lib/dashboardData";
import { conflictPairs, settleAcknowledgments } from "../../lib/dashboardInsights";
import type { DashboardPreview } from "../../lib/dashboardPreview";
import { workspaceTasks } from "../../lib/taskData";
import { taskDetail } from "../../lib/taskDetail";
import {
  composeTasks,
  conflictItems,
  deriveAttention,
  isOverdue,
  relinkDeadlines,
  sortAttention,
  taskAlerts,
  type TaskAlert,
} from "../../lib/tasks";
import type { AttentionItem, ItemDetail, Person, Project, TimelineItem } from "../../types/dashboard";
import type { Task, TaskStatus } from "../../types/tasks";
import { useLocale } from "./LocaleProvider";
import { PersistentWorkspaceProvider } from "./PersistentWorkspaceProvider";
import type { OverviewProjection } from "../../lib/workspaceApi";

export type Notice = {
  message: string;
  /** Overview items and calendar warnings: Undo toggles the completion again. */
  undoId?: string;
  /** Workspace tasks: Undo restores this exact previous status. */
  restore?: { id: string; status: TaskStatus };
};

/** The task or event form currently open (rendered by WorkspaceOverlays). */
export type FormState =
  | { kind: "task"; task?: Task; dueDate?: string }
  | { kind: "event"; event?: TimelineItem; date: string }
  | null;

interface WorkspaceContextValue {
  preview: DashboardPreview;
  firstUse: boolean;
  live: boolean;
  referenceDate: string;
  referenceTime: string;
  overview: OverviewProjection | null;
  sessionCaptured: number;
  sessionResolved: number;
  formError: string;
  saving: boolean;
  /** ONE session user for ownership, task views, calendar and alerts. */
  sessionUserId: string;
  /** Attention list derived from the CURRENT tasks and events (overdue, follow-ups, calendar warnings, captures). */
  attention: AttentionItem[];
  completedIds: ReadonlySet<string>;
  tasks: Task[];
  activeProjects: Project[];
  workspacePeople: Person[];
  events: TimelineItem[];
  /** Ids of events that overlap another meeting of the session user. */
  conflictIds: ReadonlySet<string>;
  unresolvedCount: number;
  capture: (title: string, projectId?: string) => void | Promise<void>;
  focusCapture: () => void;
  /** Bell: task alerts plus open calendar warnings. */
  alerts: TaskAlert[];
  calendarWarnings: AttentionItem[];
  alertCount: number;
  alertLabel: (alert: TaskAlert) => string;
  detail: ItemDetail | null;
  openDetail: (detail: ItemDetail) => void;
  closeDetail: () => void;
  openProject: (id: string) => void;
  openTask: (task: Task) => void;
  form: FormState;
  openTaskForm: (task?: Task, dueDate?: string) => void;
  openEventForm: (event?: TimelineItem, date?: string) => void;
  closeForm: () => void;
  saveTask: (task: Task) => void;
  saveEvent: (event: TimelineItem) => void;
  deleteEvent: (id: string) => void;
  isDone: (id: string) => boolean;
  toggleItem: (id: string) => Promise<void>;
  notice: Notice | null;
  undoNotice: () => void;
  dismissNotice: () => void;
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider(props: {
  preview: DashboardPreview;
  onFocusCapture: () => void;
  children: ReactNode;
}) {
  if (process.env.NODE_ENV === "development" && props.preview === "empty") {
    return <PreviewWorkspaceProvider {...props} />;
  }
  return <PersistentWorkspaceProvider onFocusCapture={props.onFocusCapture}>{props.children}</PersistentWorkspaceProvider>;
}

function PreviewWorkspaceProvider({
  preview,
  onFocusCapture,
  children,
}: {
  preview: DashboardPreview;
  onFocusCapture: () => void;
  children: ReactNode;
}) {
  const { locale, t, formatDate } = useLocale();
  const [workspaceItems, setWorkspaceItems] = useState<
    Record<DashboardPreview, AttentionItem[]>
  >({ populated: attentionItems, empty: [] });
  const [workspaceCompleted, setWorkspaceCompleted] = useState<
    Record<DashboardPreview, ReadonlySet<string>>
  >({ populated: new Set(), empty: new Set() });
  const [workspaceEvents, setWorkspaceEvents] = useState<
    Record<DashboardPreview, TimelineItem[]>
  >({ populated: timelineItems, empty: [] });
  // Edits (and finer statuses) layered over Overview items and the sample workspace tasks.
  const [taskEdits, setTaskEdits] = useState<Record<string, Partial<Task>>>({});
  const [form, setForm] = useState<FormState>(null);
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const resolvingIds = useRef(new Set<string>());

  const firstUse = preview === "empty";
  const items = workspaceItems[preview];
  const completedIds = workspaceCompleted[preview];
  const events = workspaceEvents[preview];
  const activeProjects = firstUse ? [] : projects;
  // The empty workspace has a real user too (the professor), so tasks are never saved without an owner.
  const sessionUserId = firstUse ? emptyWorkspaceUser.id : currentUserId;
  const workspacePeople = firstUse ? [emptyWorkspaceUser] : people;

  function setItems(update: (previous: AttentionItem[]) => AttentionItem[]) {
    setWorkspaceItems((previous) => ({
      ...previous,
      [preview]: update(previous[preview]),
    }));
  }
  function setCompletedIds(
    update: (previous: ReadonlySet<string>) => ReadonlySet<string>,
  ) {
    setWorkspaceCompleted((previous) => ({
      ...previous,
      [preview]: update(previous[preview]),
    }));
  }

  // One list for the Tasks page, search and calendar: Overview items + workspace tasks + edits.
  const tasks = useMemo(
    () =>
      composeTasks({
        items,
        completed: completedIds,
        seeds: firstUse ? [] : workspaceTasks,
        edits: taskEdits,
        me: sessionUserId,
        today: workspaceDate,
      }),
    [items, completedIds, firstUse, taskEdits, sessionUserId],
  );

  // Attention (Overview, metrics, search) and the bell are DERIVED from the current tasks and events,
  // so a moved deadline or a new assignee is reflected immediately and labels never go stale.
  const overdueText = useCallback(
    (days: number) =>
      days <= 0
        ? t("Overdue today")
        : days === 1
          ? t("1 day overdue")
          : t("{count} days overdue", { count: days }),
    [t],
  );
  // "14:00–15:00", or "10:15 (no end time)" so an assumed length is never presented as a real one.
  const spanText = useCallback(
    (event: TimelineItem) =>
      event.endTime
        ? `${event.time}–${event.endTime}`
        : `${event.time} (${t("no end time")})`,
    [t],
  );
  // Calendar warnings come from the same current events and overlap rule as the Calendar view,
  // each with a stable id, so they appear and disappear with the real conflicts.
  const pairs = useMemo(
    () => conflictPairs(events, sessionUserId),
    [events, sessionUserId],
  );
  const conflictIds = useMemo(
    () => new Set(pairs.flatMap(({ first, second }) => [first.id, second.id])),
    [pairs],
  );
  // Overdue and follow-up entries come from ALL current tasks (the same rules as the Tasks page and the
  // bell); calendar warnings come from the current overlaps. Most urgent first.
  const attention = useMemo(
    () =>
      sortAttention([
        ...deriveAttention(
          items,
          tasks,
          sessionUserId,
          workspaceDate,
          {
            overdue: overdueText,
            due: (date) => `${t("Due")} ${formatDate(date)}`,
            waiting: (date) => t("Waiting since {date}", { date: formatDate(date) }),
            open: t("Open"),
          },
          workspaceTime,
        ),
        ...conflictItems(pairs, sessionUserId, {
          title: (first, second) =>
            t("{first} overlaps {second}", { first, second }),
          description: (first, second, assumedEnd) =>
            `${formatDate(first.date, { weekday: "long" })}: ${spanText(first)} / ${spanText(second)}. ${t(
              assumedEnd
                ? "A meeting without an end time is counted as one hour."
                : "Decide which meeting to move before confirming attendance.",
            )}`,
        }),
      ]),
    [items, tasks, pairs, sessionUserId, overdueText, spanText, t, formatDate],
  );
  const unresolvedCount = attention.filter(
    (item) => !completedIds.has(item.id),
  ).length;
  // Bell: calendar warnings plus important / upcoming task alerts from ALL tasks, not just Overview items.
  const alerts = useMemo(
    () => taskAlerts(tasks, sessionUserId, workspaceDate, workspaceTime),
    [tasks, sessionUserId],
  );
  const calendarWarnings = attention.filter(
    (item) => item.kind === "calendar" && !completedIds.has(item.id),
  );
  const alertCount = alerts.length + calendarWarnings.length;

  function alertLabel({ reason, days, task }: TaskAlert) {
    if (reason === "overdue") return overdueText(days);
    if (reason === "follow-up") return t("Follow up");
    if (reason === "important") return t("Important");
    return task.dueDate ? `${t("Due")} ${formatDate(task.dueDate)}` : t("Due");
  }

  const closeDetail = useCallback(() => setDetail(null), []);
  const closeForm = useCallback(() => setForm(null), []);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 7000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  function openProject(id: string) {
    const project = getProject(id);
    if (project) setDetail(projectDetail(project, locale));
  }

  function openTask(task: Task) {
    setDetail(taskDetail(task, locale, tasks, events));
  }

  function isDone(id: string) {
    const task = tasks.find((entry) => entry.id === id);
    // Overview items, calendar warnings and anything that is not a task keep their state in completedIds.
    if (!task || items.some((item) => item.id === id)) return completedIds.has(id);
    return task.status === "completed" || task.status === "cancelled";
  }

  function setStatus(id: string, status: TaskStatus) {
    setTaskEdits((previous) => ({
      ...previous,
      [id]: { ...previous[id], status },
    }));
  }

  // Tasks that are not Overview items: toggle between done and open; Undo restores the exact previous status.
  function toggleSeedTask(id: string) {
    const task = tasks.find((item) => item.id === id);
    if (!task) return;
    const wasDone = task.status === "completed" || task.status === "cancelled";
    setStatus(id, wasDone ? "open" : "completed");
    setNotice({
      message: wasDone ? "Item reopened." : "Item resolved.",
      restore: { id, status: task.status },
    });
  }

  function saveTask(task: Task) {
    const isNew = !task.id;
    const saved: Task = {
      ...task,
      id: isNew ? createCaptureId() : task.id,
      // Provenance: created with the Add task button this session (counted as "Captured").
      source: isNew ? "capture" : task.source,
    };
    const done = saved.status === "completed" || saved.status === "cancelled";
    const fields = {
      title: saved.title,
      description: saved.description || "Captured for review.",
      assigneeId: saved.ownerId,
      projectId: saved.projectId,
      priority: saved.priority ?? ("normal" as const),
      dueDate: saved.dueDate,
    };
    if (isNew) {
      // New tasks also appear on the Overview (Attention, metrics, search).
      setItems((previous) => [
        {
          id: saved.id,
          kind: "capture",
          label: "Just captured",
          ...fields,
        },
        ...previous,
      ]);
    } else if (items.some((item) => item.id === saved.id)) {
      setItems((previous) =>
        previous.map((item) =>
          item.id === saved.id ? { ...item, ...fields } : item,
        ),
      );
    }
    if (isNew || items.some((item) => item.id === saved.id))
      setCompletedIds((previous) => {
        const next = new Set(previous);
        if (done) next.add(saved.id);
        else next.delete(saved.id);
        return next;
      });
    setTaskEdits((previous) => ({ ...previous, [saved.id]: saved }));
    setForm(null);
    setNotice({ message: isNew ? "Task added." : "Task updated." });
  }

  // Every change to the event list goes through here. An acknowledged ("resolved") overlap belongs to ONE
  // continuous overlap: when two meetings stop overlapping their acknowledgment is dropped, so the warning
  // returns if they clash again later.
  function commitEvents(next: TimelineItem[]) {
    setWorkspaceEvents((previous) => ({ ...previous, [preview]: next }));
    setCompletedIds((previous) =>
      settleAcknowledgments(previous, conflictPairs(next, sessionUserId)),
    );
  }

  function saveEvent(event: TimelineItem) {
    const isNew = !event.id;
    const saved = { ...event, id: isNew ? `event-${createCaptureId()}` : event.id };
    commitEvents(
      [...events.filter((item) => item.id !== saved.id), saved].sort((a, b) =>
        `${a.date}${a.time ?? ""}`.localeCompare(`${b.date}${b.time ?? ""}`),
      ),
    );
    // §20: when an event moves, tasks linked with an offset move with it.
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
      setItems((previous) =>
        previous.map((item) => {
          const change = changes.find((entry) => entry.id === item.id);
          return change ? { ...item, dueDate: change.dueDate } : item;
        }),
      );
      // Warn only when a task BECOMES overdue because of the move (not if it already was), using the
      // same Berlin date and time as every other overdue check.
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
    setForm(null);
    setNotice({ message });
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
    setForm(null);
    setNotice({
      message:
        linked.length > 0
          ? "Event deleted. Linked tasks keep their deadlines."
          : "Event deleted.",
    });
  }

  async function toggleItem(id: string) {
    if (id.startsWith("conflict:")) {
      // Derived calendar warning: only its resolved flag is stored.
      const wasDone = completedIds.has(id);
      setCompletedIds((previous) => {
        const next = new Set(previous);
        if (wasDone) next.delete(id);
        else next.add(id);
        return next;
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
      setCompletedIds((previous) => {
        const next = new Set(previous);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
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

  function undoNotice() {
    if (notice?.restore) setStatus(notice.restore.id, notice.restore.status);
    else if (notice?.undoId) void toggleItem(notice.undoId);
    setNotice(null);
  }

  return (
    <WorkspaceContext.Provider
      value={{
        preview,
        firstUse,
        live: false,
        referenceDate: workspaceDate,
        referenceTime: workspaceTime,
        overview: null,
        sessionCaptured: 0,
        sessionResolved: 0,
        formError: "",
        saving: false,
        sessionUserId,
        attention,
        completedIds,
        tasks,
        activeProjects,
        workspacePeople,
        events,
        conflictIds,
        unresolvedCount,
        capture: (title, projectId) => saveTask({
          id: "", title, projectId, description: "", ownerId: sessionUserId,
          status: "open", createdDate: workspaceDate, source: "capture",
        }),
        focusCapture: onFocusCapture,
        alerts,
        calendarWarnings,
        alertCount,
        alertLabel,
        detail,
        openDetail: setDetail,
        closeDetail,
        openProject,
        openTask,
        form,
        openTaskForm: (task, dueDate) => setForm({ kind: "task", task, dueDate }),
        openEventForm: (event, date) =>
          setForm({ kind: "event", event, date: date ?? event?.date ?? workspaceDate }),
        closeForm,
        saveTask,
        saveEvent,
        deleteEvent,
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
