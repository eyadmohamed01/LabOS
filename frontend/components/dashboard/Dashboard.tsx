"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  attentionDetail,
  getProject,
  projectDetail,
  timelineDetail,
} from "../../lib/dashboard";
import {
  attentionItems,
  currentUserId,
  emptyWorkspaceUser,
  projects,
  timelineItems,
  workspaceDate,
  workspaceTime,
  people,
} from "../../lib/dashboardData";
import {
  conflictPairs,
  settleAcknowledgments,
} from "../../lib/dashboardInsights";
import type {
  AttentionItem,
  ItemDetail,
  Section,
  TimelineItem,
} from "../../types/dashboard";
import { ActiveProjects } from "./ActiveProjects";
import { AttentionPanel } from "./AttentionPanel";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";
import { LocaleProvider, useLocale } from "./LocaleProvider";
import { ProjectLabel } from "./Primitives";
import { QuickCapture } from "./QuickCapture";
import { SearchDialog } from "./SearchDialog";
import { Sidebar } from "./Sidebar";
import { TimelinePanel } from "./TimelinePanel";
import { TasksView } from "./TasksView";
import { CalendarView } from "./CalendarView";
import { TaskDialog } from "./TaskDialog";
import { EventDialog } from "./EventDialog";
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
import type { Task, TaskStatus } from "../../types/tasks";
import { WorkInsights, WorkMetrics } from "./WorkMetrics";
import { ThemeToggle } from "./ThemeToggle";
import { EmptyDashboard } from "./EmptyDashboard";
import type { DashboardPreview } from "../../lib/dashboardPreview";
import { createCaptureId } from "../../lib/captureId";

type Overlay = "search" | "notifications" | "navigation" | null;
type FormState =
  | { kind: "task"; task?: Task; dueDate?: string }
  | { kind: "event"; event?: TimelineItem; date: string }
  | null;
type Notice = {
  message: string;
  /** Overview items: Undo toggles the completion again. */
  undoId?: string;
  /** Workspace tasks: Undo restores this exact previous status. */
  restore?: { id: string; status: TaskStatus };
};

export function Dashboard({
  initialPreview = "populated",
}: {
  initialPreview?: DashboardPreview;
}) {
  return (
    <LocaleProvider>
      <DashboardView initialPreview={initialPreview} />
    </LocaleProvider>
  );
}

function DashboardView({
  initialPreview,
}: {
  initialPreview: DashboardPreview;
}) {
  const { locale, setLocale, t, text, formatDate } = useLocale();
  const [preview, setPreview] = useState<DashboardPreview>(initialPreview);
  const [workspaceItems, setWorkspaceItems] = useState<
    Record<DashboardPreview, AttentionItem[]>
  >({ populated: attentionItems, empty: [] });
  const [workspaceCompleted, setWorkspaceCompleted] = useState<
    Record<DashboardPreview, ReadonlySet<string>>
  >({ populated: new Set(), empty: new Set() });
  const [workspaceEvents, setWorkspaceEvents] = useState<
    Record<DashboardPreview, TimelineItem[]>
  >({ populated: timelineItems, empty: [] });
  const firstUse = preview === "empty";
  const activeProjects = firstUse ? [] : projects;
  const events = workspaceEvents[preview];
  const schedule = events;
  const items = workspaceItems[preview];
  const completedIds = workspaceCompleted[preview];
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
  const [section, setSection] = useState<Section>("overview");
  // Edits (and finer statuses) layered over Overview items and the sample workspace tasks.
  const [taskEdits, setTaskEdits] = useState<Record<string, Partial<Task>>>({});
  const [form, setForm] = useState<FormState>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const resolvingIds = useRef(new Set<string>());

  function changePreview(next: DashboardPreview) {
    setPreview(next);
    setOverlay(null);
    setDetail(null);
    setNotice(null);
    const url = new URL(window.location.href);
    if (next === "empty") url.searchParams.set("dashboard", "empty");
    else url.searchParams.delete("dashboard");
    window.history.replaceState(null, "", url);
  }

  const pageTitle =
    section === "tasks"
      ? t("Tasks")
      : section === "calendar"
        ? t("Calendar")
        : t("Overview");

  useEffect(() => {
    document.title = `${pageTitle} · LabOS`;
  }, [pageTitle]);

  function navigate(next: Section) {
    setOverlay(null);
    if (next !== "overview" && next !== "tasks" && next !== "calendar") return;
    const same = next === section;
    setSection(next);
    requestAnimationFrame(() => headingRef.current?.focus());
    window.scrollTo({ top: 0, behavior: same ? "smooth" : "auto" });
  }

  const closeNavigation = useCallback(() => {
    setOverlay(null);
    requestAnimationFrame(() => menuRef.current?.focus());
  }, []);

  useEffect(() => {
    if (overlay !== "navigation") return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sidebarRef.current
      ?.querySelector<HTMLButtonElement>(".mobile-close")
      ?.focus();
    const desktop = window.matchMedia("(min-width: 761px)");
    const onResize = () => {
      if (desktop.matches) setOverlay(null);
    };
    desktop.addEventListener("change", onResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      desktop.removeEventListener("change", onResize);
    };
  }, [overlay]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && overlay === "navigation") {
        closeNavigation();
        return;
      }
      if (event.key === "Tab" && overlay === "navigation") {
        const controls = Array.from(
          sidebarRef.current?.querySelectorAll<HTMLElement>(
            "a[href], button:not(:disabled)",
          ) ?? [],
        );
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.matches("input, textarea, select") || target.isContentEditable)
      )
        return;
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        overlay ||
        detail ||
        form
      )
        return;
      if (event.key === "/") {
        event.preventDefault();
        setOverlay("search");
      }
      if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        setForm({ kind: "task" });
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [overlay, detail, form, closeNavigation]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 7000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  function openDetail(next: ItemDetail) {
    setOverlay(null);
    setDetail(next);
  }
  function openProject(id: string) {
    const project = getProject(id);
    if (project) openDetail(projectDetail(project, locale));
  }

  // ONE session user for ownership, task views, calendar and alerts. The empty workspace has a real
  // user too (the professor), so tasks are never saved without an owner.
  const sessionUserId = firstUse ? emptyWorkspaceUser.id : currentUserId;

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
  const workspacePeople = firstUse ? [emptyWorkspaceUser] : people;

  // Attention (Overview, metrics, search) and the bell are DERIVED from the current tasks,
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
  // Events that sit in an overlap: the one set the Timeline marks (the Calendar derives the same pairs).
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

  function openTask(task: Task) {
    openDetail(taskDetail(task, locale, tasks, events));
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
      (next ?? headingRef.current)?.focus();
    });
  }

  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          headingRef.current?.focus();
        }}
      >
        {t("Skip to content")}
      </a>
      {overlay === "navigation" && (
        <button
          className="navigation-backdrop"
          aria-label={t("Close navigation")}
          onClick={closeNavigation}
          tabIndex={-1}
        />
      )}
      <div ref={sidebarRef}>
        <Sidebar
          open={overlay === "navigation"}
          attentionCount={unresolvedCount}
          projects={activeProjects}
          memberCount={firstUse ? 0 : people.length}
          firstUse={firstUse}
          onProject={openProject}
          onClose={closeNavigation}
          section={section}
          onNavigate={navigate}
        />
      </div>
      <div className="main-shell" inert={overlay === "navigation"}>
        <header className="topbar">
          <div className="breadcrumb">
            <button
              ref={menuRef}
              className="icon-button mobile-menu"
              onClick={() => setOverlay("navigation")}
              aria-label={t("Open navigation")}
              aria-expanded={overlay === "navigation"}
            >
              <Icon name="menu" />
            </button>
            <span className="breadcrumb-workspace">{t("Workspace")}</span>
            <Icon name="chevron" size={13} />
            <span>{pageTitle}</span>
          </div>
          <div className="topbar-controls">
            <button
              className="search-trigger"
              onClick={() => setOverlay("search")}
              aria-label={t("Search workspace")}
            >
              <Icon name="search" size={17} />
              <span>{t("Search workspace…")}</span>
              <kbd>/</kbd>
            </button>
            <label className="locale-control">
              <span className="sr-only">{t("Interface language")}</span>
              <select
                value={locale}
                onChange={(event) =>
                  setLocale(event.target.value === "de" ? "de" : "en")
                }
              >
                <option value="en">EN</option>
                <option value="de">DE</option>
              </select>
            </label>
            <ThemeToggle />
            <button
              className="icon-button notification-button"
              onClick={() => setOverlay("notifications")}
              aria-label={t("View attention items")}
            >
              <Icon name="bell" size={20} />
              {alertCount > 0 && <span className="notification-dot" />}
            </button>
          </div>
        </header>
        <main id="main-content" className="dashboard-main">
          <div className="page-heading">
            <h1 ref={headingRef} tabIndex={-1}>
              {pageTitle}
            </h1>
            <time dateTime={workspaceDate}>
              {formatDate(workspaceDate, {
                weekday: "long",
                month: "long",
                year: "numeric",
              })}
            </time>
          </div>
          {process.env.NODE_ENV === "development" && (
            <div className="dashboard-preview-control">
              <span>{t("Development preview")}</span>
              <label>
                <span className="sr-only">{t("Dashboard preview")}</span>
                <select
                  value={preview}
                  onChange={(event) =>
                    changePreview(
                      event.target.value === "empty" ? "empty" : "populated",
                    )
                  }
                >
                  <option value="populated">{t("Populated Dashboard")}</option>
                  <option value="empty">{t("Empty Dashboard")}</option>
                </select>
              </label>
            </div>
          )}
          {firstUse && section === "overview" && (
            <div className="first-use-intro">
              <h2>{t("Set up your workspace")}</h2>
              <p>
                {t(
                  "Start with a task. Projects and calendar connections can be added when those features become available.",
                )}
              </p>
            </div>
          )}
          <QuickCapture onAdd={() => setForm({ kind: "task" })} />
          {section === "tasks" ? (
            <TasksView
              tasks={tasks}
              me={sessionUserId}
              projects={activeProjects}
              people={workspacePeople}
              onToggle={toggleItem}
              onOpen={openTask}
              onEdit={(task) => setForm({ kind: "task", task })}
              onAddTask={() => setForm({ kind: "task" })}
            />
          ) : section === "calendar" ? (
            <CalendarView
              events={events}
              tasks={tasks}
              me={sessionUserId}
              today={workspaceDate}
              onOpenEvent={(event) => openDetail(timelineDetail(event, locale))}
              onOpenTask={openTask}
              onAddEvent={(date) => setForm({ kind: "event", date })}
              onAddTask={(dueDate) => setForm({ kind: "task", dueDate })}
            />
          ) : firstUse ? (
            <EmptyDashboard
              items={attention}
              tasks={tasks}
              completedIds={completedIds}
              referenceDate={workspaceDate}
              events={events}
              conflicts={conflictIds}
              me={sessionUserId}
              onAddTask={() => setForm({ kind: "task" })}
              onToggle={toggleItem}
              onOpenTask={openTask}
              onDetail={openDetail}
            />
          ) : (
            <>
              <WorkMetrics
                tasks={tasks}
                schedule={events}
                referenceDate={workspaceDate}
              />
              <div className="dashboard-zones">
                <div className="work-zone">
                  <AttentionPanel
                    items={attention}
                    completedIds={completedIds}
                    onToggle={toggleItem}
                    onDetail={openDetail}
                  />
                  <WorkInsights tasks={tasks} people={workspacePeople} />
                </div>
                <TimelinePanel
                  items={events}
                  conflicts={conflictIds}
                  tasks={tasks}
                  me={sessionUserId}
                  onDetail={openDetail}
                  onOpenTask={openTask}
                />
              </div>
              <ActiveProjects
                projects={projects}
                tasks={tasks}
                onProject={openProject}
              />
            </>
          )}
          <footer className="workspace-footer">
            <span className="footer-brand">LabOS</span>
            <span>
              {t(
                firstUse
                  ? "Preview workspace · Changes reset on refresh"
                  : "Sample data · Changes reset on refresh",
              )}
            </span>
          </footer>
        </main>
      </div>
      {overlay === "search" && (
        <SearchDialog
          items={attention}
          completedIds={completedIds}
          projects={activeProjects}
          timelineItems={schedule}
          extraTasks={tasks}
          onClose={() => setOverlay(null)}
          onSelect={openDetail}
        />
      )}
      {overlay === "notifications" && (
        <Dialog title={t("Attention")} onClose={() => setOverlay(null)}>
          <div className="notification-list">
            {calendarWarnings.map((item) => (
              <button
                className="search-result"
                key={item.id}
                onClick={() => openDetail(attentionDetail(item, locale))}
              >
                <span>
                  <small className="status-calendar">{text(item.label)}</small>
                  <strong>{item.title}</strong>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
            {alerts.map((alert) => (
              <button
                className="search-result"
                key={alert.task.id}
                onClick={() => {
                  setOverlay(null);
                  openTask(alert.task);
                }}
              >
                <span>
                  <small
                    className={
                      alert.reason === "overdue"
                        ? "status-overdue"
                        : alert.reason === "follow-up"
                          ? "status-follow-up"
                          : "status-capture"
                    }
                  >
                    {alertLabel(alert)}
                  </small>
                  <strong>{alert.task.title}</strong>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
            {alertCount === 0 && (
              <p className="detail-description">
                {t("No open attention items.")}
              </p>
            )}
          </div>
        </Dialog>
      )}
      {detail && (
        <Dialog
          title={detail.title}
          eyebrow={text(detail.eyebrow)}
          onClose={() => setDetail(null)}
        >
          {detail.projectId && (
            <div className="detail-project">
              <ProjectLabel projectId={detail.projectId} />
            </div>
          )}
          <p className="detail-description">{text(detail.description)}</p>
          <dl className="detail-facts">
            {detail.facts.map((fact) => (
              <div key={fact.label}>
                <dt>{text(fact.label)}</dt>
                <dd>{text(fact.value)}</dd>
              </div>
            ))}
          </dl>
          {detail.eventId && (
            <div className="dialog-actions">
              <span />
              <button
                className="button"
                onClick={() => {
                  const event = events.find((item) => item.id === detail.eventId);
                  setDetail(null);
                  if (event)
                    setForm({ kind: "event", event, date: event.date });
                }}
              >
                {t("Edit")}
              </button>
            </div>
          )}
          {detail.attentionId && (
            <div className="dialog-actions">
              <span>
                {t(isDone(detail.attentionId) ? "Resolved" : "Open")}
              </span>
              {tasks.some((task) => task.id === detail.attentionId) && (
                <button
                  className="button"
                  onClick={() => {
                    const task = tasks.find(
                      (item) => item.id === detail.attentionId,
                    );
                    setDetail(null);
                    if (task) setForm({ kind: "task", task });
                  }}
                >
                  {t("Edit")}
                </button>
              )}
              <button
                className="button button-primary"
                onClick={() => {
                  if (detail.attentionId) void toggleItem(detail.attentionId);
                  setDetail(null);
                }}
              >
                <Icon name="check" size={16} />
                {t(
                  isDone(detail.attentionId)
                    ? "Reopen item"
                    : "Mark resolved",
                )}
              </button>
            </div>
          )}
        </Dialog>
      )}
      {form?.kind === "task" && (
        <TaskDialog
          task={form.task}
          people={workspacePeople}
          projects={activeProjects}
          events={events}
          milestones={tasks.filter(
            (task) => task.milestone && task.id !== form.task?.id,
          )}
          me={sessionUserId}
          today={workspaceDate}
          defaultDueDate={form.dueDate}
          onSave={saveTask}
          onClose={() => setForm(null)}
        />
      )}
      {form?.kind === "event" && (
        <EventDialog
          event={form.event}
          defaultDate={form.date}
          me={sessionUserId}
          people={workspacePeople}
          projects={activeProjects}
          onSave={saveEvent}
          onDelete={deleteEvent}
          onClose={() => setForm(null)}
        />
      )}
      <div className="toast-region" aria-live="polite" aria-atomic="true">
        {notice && (
          <div className="toast">
            <span className="toast-check">
              <Icon name="check" size={17} />
            </span>
            <span>{text(notice.message)}</span>
            {(notice.undoId || notice.restore) && (
              <button
                onClick={() => {
                  const { restore } = notice;
                  if (restore) setStatus(restore.id, restore.status);
                  else if (notice.undoId) void toggleItem(notice.undoId);
                  setNotice(null);
                }}
              >
                {t("Undo")}
              </button>
            )}
            <button
              className="icon-button"
              aria-label={t("Dismiss notification")}
              onClick={() => setNotice(null)}
            >
              <Icon name="close" size={15} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
