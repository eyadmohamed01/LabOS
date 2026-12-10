"use client";

import { timelineDetail } from "../../lib/dashboard";

import { useLocale } from "../providers/LocaleProvider";
import { useWorkspace } from "../providers/WorkspaceProvider";
import { CalendarView } from "./CalendarView";

export function WorkspaceCalendar() {
  const { locale } = useLocale();
  const {
    events,
    tasks,
    sessionUserId,
    openDetail,
    openTask,
    openEventForm, referenceDate,
    openTaskForm,
  } = useWorkspace();

  return (
    <CalendarView
      events={events}
      tasks={tasks}
      me={sessionUserId}
      today={referenceDate}
      onOpenEvent={(event) => openDetail(timelineDetail(event, locale))}
      onOpenTask={openTask}
      onAddEvent={(date) => openEventForm(undefined, date)}
      onAddTask={(dueDate) => openTaskForm(undefined, dueDate)}
    />
  );
}
