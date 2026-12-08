// Pure task logic from the LabOS Implementation Brief. Nothing here touches React,
// the DOM or the clock: "today" is always passed in, so every rule is testable.
// Only `import type` is used so the node:test runner can load this file directly.

import type { AttentionItem, TimelineItem } from "../types/dashboard";
import type {
  Task,
  TaskOffset,
  TaskRelation,
  TaskViewId,
} from "../types/tasks";

/** Global follow-up threshold (§24): 5 working days. */
export const DEFAULT_FOLLOW_UP_DAYS = 5;
/** "Due this week" = deadlines in the next 7 days, starting today. */
export const DUE_SOON_DAYS = 7;

const noon = (date: string) => Date.parse(`${date}T12:00:00Z`);

export function shiftDate(date: string, days: number): string {
  const next = new Date(noon(date));
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/** Weekend = Saturday/Sunday. Public holidays are a SHOULD feature (§19). */
export function isWorkingDay(date: string): boolean {
  const day = new Date(noon(date)).getUTCDay();
  return day !== 0 && day !== 6;
}

/** Moves a date by working days (Mon–Fri). Negative = earlier: 1 working day before Monday is Friday. */
export function shiftWorkingDays(date: string, amount: number): string {
  const step = amount < 0 ? -1 : 1;
  let day = date;
  for (let left = Math.abs(amount); left > 0; ) {
    day = shiftDate(day, step);
    if (isWorkingDay(day)) left--;
  }
  return day;
}

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((noon(to) - noon(from)) / 86400000);
}

/** Working days elapsed in the interval (from, to]. 0 when to <= from. */
export function workingDaysBetween(from: string, to: string): number {
  let count = 0;
  for (let day = shiftDate(from, 1); day <= to; day = shiftDate(day, 1))
    if (isWorkingDay(day)) count++;
  return count;
}

export const isActive = (task: Task) =>
  task.status === "open" || task.status === "in-progress";

/**
 * §10: a date-only deadline becomes overdue at 00:00 the following day (Berlin),
 * i.e. when `today` is later than the deadline date. For timed deadlines the caller
 * may pass the current time (HH:mm); without it a task due today is never overdue.
 */
export function isOverdue(task: Task, today: string, nowTime?: string): boolean {
  if (!isActive(task) || !task.dueDate) return false;
  if (task.dueDate < today) return true;
  return !!(
    nowTime &&
    task.dueDate === today &&
    task.dueTime &&
    task.dueTime < nowTime
  );
}

/** §9: owner = who acts, requester = who waits. */
export function relationOf(task: Task, me: string): TaskRelation {
  const { ownerId, requesterId } = task;
  if (!requesterId || requesterId === ownerId) return "personal";
  if (requesterId === me && ownerId !== me) return "waiting-for-others";
  if (ownerId === me && requesterId !== me) return "others-waiting";
  return "third-party";
}

/** Working days since the last external contact (creation date if there was none). */
export function quietWorkingDays(task: Task, today: string): number {
  return workingDaysBetween(task.lastContactDate ?? task.createdDate, today);
}

/** §24 follow-up trigger, all five conditions. */
export function needsFollowUp(
  task: Task,
  me: string,
  today: string,
  nowTime?: string,
): boolean {
  return (
    relationOf(task, me) === "waiting-for-others" &&
    isActive(task) &&
    (!task.dueDate || isOverdue(task, today, nowTime)) &&
    quietWorkingDays(task, today) >
      (task.followUpAfterDays ?? DEFAULT_FOLLOW_UP_DAYS)
  );
}

/** Active tasks that block the given milestone (derived from blocksId, §15). */
export function openBlockers(milestone: Task, tasks: readonly Task[]): Task[] {
  return tasks.filter(
    (task) => task.blocksId === milestone.id && isActive(task),
  );
}

export interface TaskContext {
  me: string;
  today: string;
  /** Current Berlin time (HH:mm). Needed so timed deadlines can be overdue on the same day. */
  nowTime?: string;
  tasks: readonly Task[];
}

/** Berlin wall-clock date and time (HH:mm) for a moment. Use it as the one "now" for all overdue checks. */
export function berlinClock(now: Date = new Date()): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)!.value;
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}

export function matchesView(
  view: TaskViewId,
  task: Task,
  { me, today, nowTime, tasks }: TaskContext,
): boolean {
  const relation = relationOf(task, me);
  switch (view) {
    case "active":
      return isActive(task);
    case "overdue": // My overdue: owner = me and deadline passed (§24)
      return task.ownerId === me && isOverdue(task, today, nowTime);
    case "waiting": // Waiting for others
      return relation === "waiting-for-others" && isActive(task);
    case "waiting-me": // Others waiting for me
      return relation === "others-waiting" && isActive(task);
    case "week": // My tasks with a deadline in the next 7 days
      return (
        task.ownerId === me &&
        isActive(task) &&
        !!task.dueDate &&
        task.dueDate >= today &&
        task.dueDate < shiftDate(today, DUE_SOON_DAYS)
      );
    case "blocked":
      return (
        !!task.milestone &&
        isActive(task) &&
        openBlockers(task, tasks).length > 0
      );
    case "done":
      return !isActive(task);
  }
}

/** Earliest deadline first, tasks without a deadline last, then A–Z. */
export function byDeadline(a: Task, b: Task): number {
  const left = a.dueDate ? `${a.dueDate}${a.dueTime ?? "23:59"}` : "9999";
  const right = b.dueDate ? `${b.dueDate}${b.dueTime ?? "23:59"}` : "9999";
  return left.localeCompare(right) || a.title.localeCompare(b.title);
}

/**
 * Builds the single task list used by the Tasks page, search and calendar.
 * - Overview items become tasks; their done-ness lives in `completed` (Overview truth),
 *   the finer statuses (in-progress / cancelled) live in `edits`.
 * - Fully specified `seeds` (workspace tasks) get `edits` applied on top.
 * Calendar warnings are not tasks and are skipped.
 */
export function composeTasks({
  items,
  completed,
  seeds,
  edits,
  me,
  today,
}: {
  items: readonly AttentionItem[];
  completed: ReadonlySet<string>;
  seeds: readonly Task[];
  edits: Readonly<Record<string, Partial<Task>>>;
  me: string;
  today: string;
}): Task[] {
  const fromItems = items
    .filter((item) => item.kind !== "calendar")
    .map((item): Task => {
      const done = completed.has(item.id);
      const edit = edits[item.id];
      const wanted = edit?.status;
      return {
        ...attentionToTask(item, done, me, today),
        ...edit,
        status: done
          ? wanted === "cancelled"
            ? "cancelled"
            : "completed"
          : wanted === "in-progress"
            ? "in-progress"
            : "open",
      };
    });
  const fromSeeds = seeds.map((seed): Task => ({ ...seed, ...edits[seed.id] }));
  return [...fromItems, ...fromSeeds];
}

/* ───────────────── event-relative deadlines (§19, §20) ───────────────── */

/** Offset 0 uses the event's date and time; any other offset gives a date-only deadline. */
export function deadlineFromOffset(
  event: { date: string; time?: string },
  offset: TaskOffset,
): { dueDate: string; dueTime?: string } {
  if (offset.amount === 0) return { dueDate: event.date, dueTime: event.time };
  return {
    dueDate:
      offset.unit === "working-days"
        ? shiftWorkingDays(event.date, offset.amount)
        : shiftDate(event.date, offset.amount),
  };
}

/**
 * §19: true when saving these values turns a task with an event-relative offset into an absolute one, i.e.
 * its deadline was edited by hand or it was linked to another event. The task form uses this single condition
 * both to warn and to decide whether the offset survives the save.
 */
export function offsetIsCleared(
  task: Pick<Task, "offset" | "dueDate" | "dueTime" | "eventId"> | undefined,
  next: { dueDate?: string; dueTime?: string; eventId?: string },
): boolean {
  return (
    !!task?.offset &&
    ((next.dueDate ?? "") !== (task.dueDate ?? "") ||
      (next.dueTime ?? "") !== (task.dueTime ?? "") ||
      (next.eventId ?? "") !== (task.eventId ?? ""))
  );
}

/** Deadlines that change when `event` moves: only tasks linked to it WITH an offset, and only real changes. */
export function relinkDeadlines(
  tasks: readonly Task[],
  event: { id: string; date: string; time?: string },
): { id: string; dueDate: string; dueTime?: string }[] {
  const changes: { id: string; dueDate: string; dueTime?: string }[] = [];
  for (const task of tasks) {
    if (task.eventId !== event.id || !task.offset) continue;
    const next = deadlineFromOffset(event, task.offset);
    if (next.dueDate !== task.dueDate || next.dueTime !== task.dueTime)
      changes.push({ id: task.id, ...next });
  }
  return changes;
}

/** True when the task is just another view of its linked event: same day and same time (offset 0). */
export function mirroredByEvent(
  task: Task,
  events: readonly { id: string; date: string; time?: string }[],
): boolean {
  const event = events.find((item) => item.id === task.eventId);
  return (
    !!event &&
    !!task.dueDate &&
    event.date === task.dueDate &&
    (event.time ?? "") === (task.dueTime ?? "")
  );
}

/**
 * My active task deadlines for the calendar views. A task that merely mirrors its linked event is left out
 * so the same moment is not drawn twice, unless it is overdue: then the event is over but the task is not.
 */
export function calendarDeadlines(
  tasks: readonly Task[],
  events: readonly { id: string; date: string; time?: string }[],
  me: string,
  today: string,
  nowTime?: string,
): Task[] {
  return tasks.filter(
    (task) =>
      isActive(task) &&
      !!task.dueDate &&
      task.ownerId === me &&
      (!mirroredByEvent(task, events) || isOverdue(task, today, nowTime)),
  );
}

/* ───────────────── Attention + bell, derived from current task state ───────────────── */

export interface AttentionLabels {
  overdue: (days: number) => string;
  due: (date: string) => string;
  /** "Waiting since {date}" for follow-ups. */
  waiting?: (date: string) => string;
  /** Label for a plain item that has neither a deadline nor a reason to be flagged. */
  open?: string;
}

/**
 * Why a task belongs in Attention. This is exactly the eligibility the Tasks page and the bell use:
 * my task past its deadline → "overdue"; a task I am waiting on that passed the §24 trigger → "follow-up".
 */
export function attentionReason(
  task: Task,
  me: string,
  today: string,
  nowTime?: string,
): "overdue" | "follow-up" | null {
  if (!isActive(task)) return null;
  if (task.ownerId === me && isOverdue(task, today, nowTime)) return "overdue";
  if (needsFollowUp(task, me, today, nowTime)) return "follow-up";
  return null;
}

/**
 * Derives the Attention list from the CURRENT tasks, so it never disagrees with the Tasks page or the bell.
 * - Every active task is checked with attentionReason(): Overview items AND workspace tasks alike.
 * - A task with an Overview item (a captured task, a sample task) keeps that item as its single entry,
 *   re-labelled from the task; a task without one gets an entry built from the task. No duplicates.
 * - An item that was overdue / follow-up but no longer qualifies is demoted to a plain item, never dropped,
 *   so counts and charts stay correct. "capture" is provenance only and is not re-derived.
 * - Done tasks and calendar warnings are left untouched (calendar warnings come from conflictItems).
 */
export function deriveAttention(
  items: readonly AttentionItem[],
  tasks: readonly Task[],
  me: string,
  today: string,
  labels: AttentionLabels,
  nowTime?: string,
): AttentionItem[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const waiting = (task: Task) =>
    labels.waiting?.(task.lastContactDate ?? task.createdDate) ??
    `Waiting since ${task.lastContactDate ?? task.createdDate}`;
  const labelFor = (reason: "overdue" | "follow-up", task: Task) =>
    reason === "overdue"
      ? labels.overdue(daysBetween(task.dueDate!, today))
      : waiting(task);

  const entries: AttentionItem[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (item.kind === "calendar") continue;
    seen.add(item.id);
    const task = byId.get(item.id);
    if (!task || !isActive(task)) {
      entries.push(item);
      continue;
    }
    const reason = attentionReason(task, me, today, nowTime);
    if (reason) {
      entries.push({ ...item, kind: reason, label: labelFor(reason, task) });
    } else if (item.kind === "overdue" || item.kind === "follow-up") {
      entries.push({
        ...item,
        kind: "capture" as const,
        label: task.dueDate
          ? labels.due(task.dueDate)
          : (labels.open ?? "Open"),
      });
    } else entries.push(item);
  }
  for (const task of tasks) {
    if (seen.has(task.id)) continue;
    const reason = attentionReason(task, me, today, nowTime);
    if (!reason) continue;
    entries.push({
      id: task.id,
      title: task.title,
      kind: reason,
      label: labelFor(reason, task),
      description: task.description,
      projectId: task.projectId,
      assigneeId: task.ownerId,
      priority: task.priority ?? "normal",
      dueDate: task.dueDate,
    });
  }
  return entries;
}

const attentionRank: Record<AttentionItem["kind"], number> = {
  overdue: 0,
  calendar: 1,
  "follow-up": 2,
  capture: 3,
};
const priorityRank = { high: 0, normal: 1, low: 2 } as const;

/**
 * What matters first: overdue, then calendar conflicts, then follow-ups, then everything else; inside a
 * group high priority first, then the oldest deadline. Stable, so ties keep their order.
 */
export function sortAttention(items: readonly AttentionItem[]): AttentionItem[] {
  return [...items].sort(
    (a, b) =>
      attentionRank[a.kind] - attentionRank[b.kind] ||
      priorityRank[a.priority ?? "normal"] - priorityRank[b.priority ?? "normal"] ||
      (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"),
  );
}

/**
 * Calendar-conflict warnings for the Attention list and the bell, from the SAME pairs the Calendar highlights
 * (see conflictPairs). They are derived, never stored, so they vanish when the overlap is resolved.
 */
export function conflictItems(
  pairs: readonly {
    id: string;
    first: TimelineItem;
    second: TimelineItem;
    assumedEnd?: boolean;
  }[],
  me: string,
  labels: {
    title: (first: string, second: string) => string;
    /** `assumedEnd` is true when a meeting has no end time and its length is assumed. */
    description: (
      first: TimelineItem,
      second: TimelineItem,
      assumedEnd: boolean,
    ) => string;
  },
): AttentionItem[] {
  return pairs.map(({ id, first, second, assumedEnd }) => ({
    id,
    title: labels.title(first.title, second.title),
    kind: "calendar" as const,
    label: "Calendar conflict",
    description: labels.description(first, second, !!assumedEnd),
    projectId: first.projectId ?? second.projectId,
    assigneeId: me,
    priority: "high" as const,
    dueDate: first.date,
  }));
}

/** Overview counts from the FULL task list (Overview items, workspace tasks and edits alike). */
export function taskMetrics(
  tasks: readonly Task[],
  schedule: readonly TimelineItem[],
  referenceDate: string,
) {
  const reference = noon(referenceDate);
  const open = tasks.filter(isActive).length;
  return {
    open,
    // "Resolved" = completed or cancelled, i.e. no longer active.
    resolved: tasks.length - open,
    // Provenance, not state: tasks created with the Add task button this session.
    captured: tasks.filter((task) => task.source === "capture").length,
    deadlines: schedule.filter(
      (item) =>
        item.kind === "deadline" &&
        noon(item.date) >= reference &&
        noon(item.date) < reference + 7 * 86400000,
    ).length,
  };
}

/** Open / overdue task counts for one project, from the full task list. */
export function projectCounts(
  projectId: string,
  tasks: readonly Task[],
  today: string,
  nowTime?: string,
) {
  const open = tasks.filter(
    (task) => task.projectId === projectId && isActive(task),
  );
  return {
    open: open.length,
    overdue: open.filter((task) => isOverdue(task, today, nowTime)).length,
  };
}

export type AlertReason = "overdue" | "follow-up" | "important" | "upcoming";
/** "Upcoming" = due within this many days; "important" = high priority due within IMPORTANT_DAYS. */
export const UPCOMING_DAYS = 2;
export const IMPORTANT_DAYS = 7;

export interface TaskAlert {
  task: Task;
  reason: AlertReason;
  /** Days overdue (overdue) or days until the deadline (important / upcoming). */
  days: number;
}

const alertOrder: AlertReason[] = ["overdue", "follow-up", "important", "upcoming"];

/**
 * Bell alerts, from the full task list. One alert per task, strongest reason wins:
 *   overdue (my task, deadline passed) > follow-up (§24 trigger) > important (my high-priority task
 *   due within 7 days) > upcoming (my task due within 2 days).
 */
export function taskAlerts(
  tasks: readonly Task[],
  me: string,
  today: string,
  nowTime?: string,
): TaskAlert[] {
  const alerts: TaskAlert[] = [];
  for (const task of tasks) {
    if (!isActive(task)) continue;
    const mine = task.ownerId === me;
    const until = task.dueDate ? daysBetween(today, task.dueDate) : undefined;
    if (mine && isOverdue(task, today, nowTime))
      alerts.push({ task, reason: "overdue", days: Math.max(0, -(until ?? 0)) });
    else if (needsFollowUp(task, me, today, nowTime))
      alerts.push({ task, reason: "follow-up", days: quietWorkingDays(task, today) });
    else if (mine && until !== undefined && until >= 0) {
      if (task.priority === "high" && until <= IMPORTANT_DAYS)
        alerts.push({ task, reason: "important", days: until });
      else if (until <= UPCOMING_DAYS)
        alerts.push({ task, reason: "upcoming", days: until });
    }
  }
  return alerts.sort(
    (a, b) =>
      alertOrder.indexOf(a.reason) - alertOrder.indexOf(b.reason) ||
      byDeadline(a.task, b.task),
  );
}

/** Newest creation date first. Array.sort is stable, so ties keep their original order. */
export function byNewest(a: Task, b: Task): number {
  return b.createdDate.localeCompare(a.createdDate);
}

/**
 * Bridges the dashboard's existing sample AttentionItems to the Task model.
 * A "follow-up" item owned by someone else means the current user is waiting for them.
 * Calendar warnings are not tasks and must be filtered out by the caller.
 */
export function attentionToTask(
  item: AttentionItem,
  completed: boolean,
  me: string,
  today: string,
): Task {
  return {
    id: item.id,
    title: item.title,
    description: item.description,
    ownerId: item.assigneeId,
    createdById: me,
    requesterId:
      item.kind === "follow-up" && item.assigneeId && item.assigneeId !== me
        ? me
        : undefined,
    dueDate: item.dueDate,
    projectId: item.projectId,
    status: completed ? "completed" : "open",
    createdDate: today,
    lastContactDate: item.waitingSince,
    followUpAfterDays: item.followUpAfterDays,
    source: item.kind === "capture" ? "capture" : "manual",
    priority: item.priority,
  };
}
