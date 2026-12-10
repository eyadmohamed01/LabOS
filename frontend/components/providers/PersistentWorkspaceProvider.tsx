"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useApiClient } from "../../hooks/useApiClient";
import { projectDetail, timelineDetail } from "../../lib/dashboard";
import { taskDetail } from "../../lib/taskDetail";
import { daysBetween, isActive, isOverdue, taskAlerts } from "../../lib/tasks";
import {
  endpoint, execute, jsonWrite, readWorkspace, taskPayload, workspaceClock,
  type WorkspaceAccess, type WorkspaceData,
} from "../../lib/workspaceApi";
import type { AttentionItem, ItemDetail, Project, TimelineItem } from "../../types/dashboard";
import type { Task, TaskStatus } from "../../types/tasks";
import { useLocale } from "./LocaleProvider";
import { WorkspaceContext, type FormState, type Notice } from "./WorkspaceProvider";

function saveMessage(error: unknown) {
  return error instanceof Error ? error.message : "Could not save workspace changes.";
}

export function PersistentWorkspaceProvider({
  children, onFocusCapture,
}: {
  children: ReactNode;
  onFocusCapture: () => void;
}) {
  const api = useApiClient();
  const { locale, t, formatDate } = useLocale();
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [form, setForm] = useState<FormState>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [resolved, setResolved] = useState<AttentionItem[]>([]);
  const [sessionCaptured, setSessionCaptured] = useState(0);
  const [sessionResolved, setSessionResolved] = useState<ReadonlySet<string>>(new Set());
  const mounted = useRef(false);
  const busy = useRef(false);
  const request = useRef<{ title: string; projectId?: string; id: string } | null>(null);
  const loadVersion = useRef(0);

  const reload = useCallback(async (access?: WorkspaceAccess) => {
    const version = ++loadVersion.current;
    try {
      const current = access ?? (await execute<WorkspaceAccess[]>(api, "/api/workspaces"))[0];
      if (!current) throw new Error("You do not have an assigned workspace yet.");
      const next = await readWorkspace(api, current);
      if (mounted.current && version === loadVersion.current) {
        setData(next);
        setLoadError("");
      }
      return next;
    } catch (error) {
      if (mounted.current && version === loadVersion.current) setLoadError(saveMessage(error));
      return null;
    } finally {
      if (mounted.current && version === loadVersion.current) setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    mounted.current = true;
    void reload();
    return () => {
      mounted.current = false;
      loadVersion.current++;
    };
  }, [reload]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 7000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const closeDetail = useCallback(() => setDetail(null), []);
  const closeForm = useCallback(() => {
    if (!busy.current) setForm(null);
  }, []);

  if (!data) {
    return (
      <main className="dashboard-main" aria-live="polite">
        <h1>Workspace</h1>
        {loading ? <p>Loading workspace…</p> : (
          <>
            <p role="alert">{loadError}</p>
            <button type="button" className="button" onClick={() => { setLoading(true); void reload(); }}>
              Try again
            </button>
          </>
        )}
      </main>
    );
  }
  const { access, overview, tasks, events, people } = data;
  const clock = workspaceClock(overview.asOf, overview.timezone);
  const root = (tail: string) => endpoint(access.id, tail);
  const activeProjects: Project[] = overview.activeProjects.items.map((row) => ({
    ...row, dueDate: row.dueDate ?? "", nextMilestone: row.nextMilestone?.title ?? "",
    status: row.status === "needs-attention" ? "Needs attention" : "On track", tone: "violet",
  }));
  const liveAttention: AttentionItem[] = overview.attention.items.map((item) => {
    const [left, right] = item.conflict?.events ?? [];
    const lateDays = item.dueDate ? daysBetween(item.dueDate, clock.date) : 0;
    const overdue = lateDays <= 0 ? t("Overdue today") : lateDays === 1
      ? t("1 day overdue") : t("{count} days overdue", { count: lateDays });
    return {
      id: item.source.kind === "calendar-conflict" ? "conflict:" + item.source.id : item.source.id,
      kind: item.kind, priority: item.priority ?? "normal", assigneeId: item.ownerId ?? access.personId,
      projectId: item.projectId ?? undefined, dueDate: item.dueDate ?? undefined,
      title: left && right ? t("{first} overlaps {second}", { first: left.title, second: right.title }) : item.title,
      description: item.conflict?.assumedEnd
        ? t("A meeting without an end time is counted as one hour.") : item.description,
      label: item.kind === "overdue" ? overdue : item.kind === "follow-up" && item.waitingSince
        ? t("Waiting since {date}", { date: formatDate(item.waitingSince) })
        : item.kind === "calendar" ? t("Schedule conflict") : t("Just captured"),
    };
  });
  const attention = [...liveAttention, ...resolved.filter((row) => !liveAttention.some((item) => item.id === row.id))];
  const completedIds = new Set([...dismissed, ...tasks.filter((task) => !isActive(task)).map((task) => task.id)]);
  const conflictIds = new Set(
    overview.attention.items.flatMap((item) => item.source.kind === "calendar-conflict" ? item.source.id.split(":") : []),
  );
  const alerts = taskAlerts(tasks, access.personId, clock.date, clock.time);
  const calendarWarnings = liveAttention.filter((item) => item.kind === "calendar" && !dismissed.has(item.id));
  const unresolvedCount = attention.filter((item) => !completedIds.has(item.id)).length;

  async function write<T>(action: () => Promise<T>): Promise<{ saved: T; after: WorkspaceData | null }> {
    if (busy.current) throw new Error("Another change is saving. Please wait.");
    if (access.role === "viewer") throw new Error("You cannot edit this workspace.");
    busy.current = true;
    setSaving(true);
    try {
      const saved = await action();
      const after = await reload(access);
      return { saved, after };
    } finally {
      busy.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  async function capture(title: string, projectId?: string) {
    if (!request.current || request.current.title !== title || request.current.projectId !== projectId) {
      request.current = { title, projectId, id: crypto.randomUUID() };
    }
    const key = request.current.id;
    await write(() => execute<Task>(api, root("tasks"), jsonWrite("POST", {
      title, projectId, source: "capture", requestId: key,
    })));
    request.current = null;
    setSessionCaptured((count) => count + 1);
    setNotice({ message: "Task added." });
  }

  async function saveTask(task: Task) {
    setFormError("");
    try {
      await write(() => execute<Task>(
        api, root(task.id ? "tasks/" + encodeURIComponent(task.id) : "tasks"),
        jsonWrite(task.id ? "PUT" : "POST", taskPayload(task)),
      ));
      setForm(null);
      setNotice({ message: task.id ? "Task updated." : "Task added." });
    } catch (error) {
      setFormError(saveMessage(error));
    }
  }

  async function saveEvent(event: TimelineItem) {
    setFormError("");
    const { id, ...body } = event;
    try {
      const { after } = await write(() => execute<TimelineItem>(
        api, root(id ? "events/" + encodeURIComponent(id) : "events"),
        jsonWrite(id ? "PUT" : "POST", body),
      ));
      const changed = after?.tasks.filter((task) => task.eventId === id && tasks.some(
        (past) => past.id === task.id && (past.dueDate !== task.dueDate || past.dueTime !== task.dueTime),
      )) ?? [];
      const nowOverdue = changed.some((task) => {
        const previous = tasks.find((past) => past.id === task.id);
        return previous && !isOverdue(previous, clock.date, clock.time) && isOverdue(task, clock.date, clock.time);
      });
      setForm(null);
      setNotice({ message: !id ? "Event added." : nowOverdue
        ? "Calendar changed – a linked task is now overdue."
        : changed.length ? "Event updated. Linked task deadlines were recalculated." : "Event updated." });
    } catch (error) {
      setFormError(saveMessage(error));
    }
  }

  async function deleteEvent(id: string) {
    setFormError("");
    try {
      await write(() => execute<void>(api, root("events/" + encodeURIComponent(id)), { method: "DELETE" }));
      setForm(null);
      setNotice({ message: tasks.some((task) => task.eventId === id)
        ? "Event deleted. Linked tasks keep their deadlines." : "Event deleted." });
    } catch (error) {
      setFormError(saveMessage(error));
    }
  }

  async function setStatus(id: string, status: TaskStatus) {
    await write(() => execute<Task>(
      api, root("tasks/" + encodeURIComponent(id) + "/status"), jsonWrite("PATCH", { status }),
    ));
    const row = attention.find((item) => item.id === id);
    setSessionResolved((previous) => {
      const next = new Set(previous);
      if (status === "completed" || status === "cancelled") next.add(id);
      else next.delete(id);
      return next;
    });
    setResolved((previous) => {
      const other = previous.filter((item) => item.id !== id);
      return row && (status === "completed" || status === "cancelled") ? [...other, row] : other;
    });
  }

  async function toggleItem(id: string) {
    if (id.startsWith("conflict:")) {
      setDismissed((previous) => {
        const next = new Set(previous);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      return;
    }
    const task = tasks.find((row) => row.id === id);
    if (!task || busy.current) return;
    try {
      const wasOpen = isActive(task);
      await setStatus(id, wasOpen ? "completed" : "open");
      setNotice({ message: wasOpen ? "Item resolved." : "Item reopened.", restore: { id, status: task.status } });
    } catch (error) {
      setNotice({ message: saveMessage(error) });
    }
  }

  function undoNotice() {
    const prior = notice?.restore;
    setNotice(null);
    if (prior) void setStatus(prior.id, prior.status).catch((error) => setNotice({ message: saveMessage(error) }));
  }

  return (
    <WorkspaceContext.Provider value={{
      preview: "populated", firstUse: false, live: true, overview, referenceDate: clock.date,
      referenceTime: clock.time, sessionCaptured, sessionResolved: sessionResolved.size,
      sessionUserId: access.personId, attention, completedIds, tasks, activeProjects, workspacePeople: people,
      events, conflictIds, unresolvedCount, capture, focusCapture: onFocusCapture, alerts, calendarWarnings,
      alertCount: alerts.length + calendarWarnings.length,
      alertLabel: ({ reason, days, task }) => reason === "overdue"
        ? (days <= 0 ? t("Overdue today") : t("{count} days overdue", { count: days }))
        : reason === "follow-up" ? t("Follow up") : reason === "important" ? t("Important")
        : task.dueDate ? t("Due") + " " + formatDate(task.dueDate) : t("Due"),
      detail, openDetail: (item) => {
        const task = tasks.find((row) => row.id === item.attentionId);
        const event = events.find((row) => row.id === item.eventId);
        setDetail(task ? taskDetail(task, locale, tasks, events, people)
          : event ? timelineDetail(event, locale, people) : item);
      }, closeDetail,
      openProject: (id) => {
        const project = activeProjects.find((row) => row.id === id);
        if (project) setDetail(projectDetail(project, locale, people));
      },
      openTask: (task) => setDetail(taskDetail(task, locale, tasks, events, people)),
      form, openTaskForm: (task, dueDate) => { setFormError(""); setForm({ kind: "task", task, dueDate }); },
      openEventForm: (event, date) => {
        setFormError(""); setForm({ kind: "event", event, date: date ?? event?.date ?? clock.date });
      },
      closeForm, saveTask, saveEvent, deleteEvent, isDone: (id) => completedIds.has(id), toggleItem,
      notice, undoNotice, dismissNotice: () => setNotice(null), formError, saving,
    }}>
      {loadError && (
        <div role="alert" className="detail-description">
          Workspace data could not be refreshed. <button className="button" onClick={() => void reload(access)}>Retry</button>
        </div>
      )}
      {children}
    </WorkspaceContext.Provider>
  );
}
