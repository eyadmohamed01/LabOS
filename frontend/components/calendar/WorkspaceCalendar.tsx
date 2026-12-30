"use client";

import { useEffect, useState } from "react";
import { attentionDetail, timelineDetail } from "../../lib/dashboard";
import { workspaceDate } from "../../lib/dashboardData";
import { taskDetail } from "../../lib/taskDetail";
import type { Task } from "../../types/tasks";
import { useLocale } from "../providers/LocaleProvider";
import { useWorkspace } from "../providers/WorkspaceProvider";
import { CalendarSyncDialog } from "./CalendarSyncDialog";
import { CalendarView } from "./CalendarView";

export function WorkspaceCalendar() {
  const { locale } = useLocale();
  const {
    events,
    items,
    tasks,
    sessionUserId,
    openDetail,
    openEventForm,
    focusCapture,
    announce,
  } = useWorkspace();
  const [syncOpen, setSyncOpen] = useState(false);

  // The backend sends the browser back here after the Google / Outlook sign-in (?sync=connected|error).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("sync");
    if (!result) return;
    announce(
      result === "connected"
        ? "Calendar connected. You can pull its events now."
        : "The calendar could not be connected.",
    );
    if (result === "connected") setSyncOpen(true);
    params.delete("sync");
    params.delete("provider");
    const query = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}`,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Same rule as the Tasks page: an Overview item opens with its "Mark resolved" action.
  function openTask(task: Task) {
    const item = items.find((entry) => entry.id === task.id);
    openDetail(item ? attentionDetail(item, locale) : taskDetail(task, locale, events));
  }

  return (
    <>
      <CalendarView
        events={events}
        tasks={tasks}
        me={sessionUserId}
        today={workspaceDate}
        onOpenEvent={(event) => openDetail(timelineDetail(event, locale))}
        onOpenTask={openTask}
        onAddEvent={(date) => openEventForm(undefined, date)}
        // Tasks are created with the quick-capture box; it has no date field yet.
        onAddTask={() => focusCapture()}
        onSync={() => setSyncOpen(true)}
      />
      {syncOpen && <CalendarSyncDialog onClose={() => setSyncOpen(false)} />}
    </>
  );
}
