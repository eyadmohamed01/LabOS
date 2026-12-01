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
} from "../../lib/dashboardData";
import type { DashboardPreview } from "../../lib/dashboardPreview";
import { workspaceTasks } from "../../lib/taskData";
import { attentionToTask } from "../../lib/tasks";
import type { AttentionItem, ItemDetail, Person, Project, TimelineItem } from "../../types/dashboard";
import type { Task, TaskStatus } from "../../types/tasks";
import { useLocale } from "./LocaleProvider";

type Notice = {
  message: string;
  undoId?: string;
  restore?: { id: string; status: TaskStatus };
};

interface WorkspaceContextValue {
  preview: DashboardPreview;
  firstUse: boolean;
  items: AttentionItem[];
  completedIds: ReadonlySet<string>;
  tasks: Task[];
  activeProjects: Project[];
  workspacePeople: Person[];
  schedule: TimelineItem[];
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
  showNotice: (message: string) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({
  preview,
  children,
}: {
  preview: DashboardPreview;
  children: ReactNode;
}) {
  const { locale } = useLocale();
  const [workspaceItems, setWorkspaceItems] = useState<
    Record<DashboardPreview, AttentionItem[]>
  >({ populated: attentionItems, empty: [] });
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
  const items = workspaceItems[preview];
  const completedIds = workspaceCompleted[preview];
  const activeProjects = firstUse ? [] : projects;
  const workspacePeople = firstUse ? [] : people;
  const schedule = firstUse ? [] : timelineItems;
  const unresolvedCount = items.filter((item) => !completedIds.has(item.id)).length;

  const tasks = useMemo(
    () => [
      ...items
        .filter((item) => item.kind !== "calendar")
        .map((item) => attentionToTask(item, completedIds.has(item.id), currentUserId, workspaceDate)),
      ...(firstUse
        ? []
        : workspaceTasks.map((task) => ({
            ...task,
            status: taskStatuses[task.id] ?? task.status,
          }))),
    ],
    [items, completedIds, firstUse, taskStatuses],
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
        items,
        completedIds,
        tasks,
        activeProjects,
        workspacePeople,
        schedule,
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
        showNotice: (message) => setNotice({ message }),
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
