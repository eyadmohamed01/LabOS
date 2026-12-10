"use client";
import { useLocale } from "../providers/LocaleProvider";

import { useMemo, useState, type ReactNode } from "react";
import { addDays, timelineDetail, timelinePeriod } from "../../lib/dashboard";
import { useWorkspace } from "../providers/WorkspaceProvider";
import { calendarDeadlines, isOverdue } from "../../lib/tasks";
import type { ItemDetail, TimelineItem } from "../../types/dashboard";
import type { Task } from "../../types/tasks";
import { Icon } from "../ui/Icon";

const periods = ["Today", "Tomorrow", "Coming up", "Later"] as const;

type Entry =
  | { type: "event"; key: string; date: string; sort: string; event: TimelineItem }
  | { type: "task"; key: string; date: string; sort: string; task: Task };

export function TimelinePanel({
  items: baseItems,
  conflicts,
  tasks = [],
  me,
  onDetail,
  onOpenTask,
  emptyContent,
}: {
  items: TimelineItem[];
  /** Ids of events that overlap another meeting of the session user (derived once, shared with the Calendar). */
  conflicts: ReadonlySet<string>;
  /** Current tasks: the session user's upcoming deadlines are listed next to the events. */
  tasks?: Task[];
  me?: string;
  onDetail: (detail: ItemDetail) => void;
  onOpenTask?: (task: Task) => void;
  emptyContent?: ReactNode;
}) {
  const { t, text, locale, formatDate } = useLocale();
  const { overview, referenceDate: workspaceDate, referenceTime: workspaceTime } = useWorkspace();
  const projection = overview?.timeline;
  const items = projection ? baseItems.filter((event) => projection.items.some(
    (row) => row.source.kind === "calendar-event" && row.source.id === event.id,
  )) : baseItems;

  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [onlyDeadlines, setOnlyDeadlines] = useState(false);
  // Upcoming deadlines of my tasks. Overdue ones are in Attention, and a task that just mirrors its linked
  // event is not listed twice.
  const upcomingTasks = useMemo(
    () =>
      projection ? tasks.filter((task) => projection.items.some(
        (row) => row.source.kind === "task" && row.source.id === task.id,
      )) : me && onOpenTask
        ? calendarDeadlines(tasks, items, me, workspaceDate, workspaceTime).filter(
            (task) =>
              task.dueDate! >= workspaceDate &&
              !isOverdue(task, workspaceDate, workspaceTime),
          )
        : [],
    [tasks, items, me, onOpenTask, projection, workspaceDate, workspaceTime],
  );
  const entries: Entry[] = [
    ...items
      .filter((item) => !onlyDeadlines || item.kind !== "meeting")
      .map((event): Entry => ({
        type: "event",
        key: event.id,
        date: event.date,
        sort: `${event.date}${event.time ?? "00:00"}`,
        event,
      })),
    ...upcomingTasks.map((task): Entry => ({
      type: "task",
      key: `task:${task.id}`,
      date: task.dueDate!,
      sort: `${task.dueDate}${task.dueTime ?? "23:59"}`,
      task,
    })),
  ].sort((a, b) => a.sort.localeCompare(b.sort));
  const next = [
    ...items
      .filter((item) => item.kind === "deadline" && item.date >= workspaceDate)
      .map((event) => ({
        sort: `${event.date}${event.time ?? "23:59"}`,
        title: event.title,
        date: event.date,
        time: event.time,
        open: () => onDetail(timelineDetail(event, locale)),
      })),
    ...upcomingTasks.map((task) => ({
      sort: `${task.dueDate}${task.dueTime ?? "23:59"}`,
      title: task.title,
      date: task.dueDate!,
      time: task.dueTime,
      open: () => onOpenTask?.(task),
    })),
  ].sort((a, b) => a.sort.localeCompare(b.sort));
  const nextRow = projection?.nextDeadline;
  const nextDeadline = nextRow ? {
    title: nextRow.title, date: nextRow.date, time: nextRow.time,
    open: () => {
      if (nextRow.source.kind === "task") {
        const task = tasks.find((row) => row.id === nextRow.source.id);
        if (task) onOpenTask?.(task);
      } else {
        const event = baseItems.find((row) => row.id === nextRow.source.id);
        if (event) onDetail(timelineDetail(event, locale));
      }
    },
  } : projection ? undefined : next[0];
  const todayCount = projection ? projection.todayCount :
    items.filter((item) => item.date === workspaceDate).length +
    upcomingTasks.filter((task) => task.dueDate === workspaceDate).length;

  function toggle(period: string) {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(period)) next.delete(period);
      else next.add(period);
      return next;
    });
  }

  if (items.length === 0 && upcomingTasks.length === 0 && emptyContent)
    return emptyContent;

  return (
    <section aria-labelledby="timeline-heading" className="timeline-zone">
      <div className="section-heading">
        <div>
          <h2 id="timeline-heading">
            <span className="section-marker marker-violet" />
            {t("Timeline")}
          </h2>
        </div>
        <span className="timeline-today-count">
          {todayCount === null ? "—" : t("{count} today", { count: todayCount })}
        </span>
      </div>
      <div className="panel timeline-panel">
        {nextDeadline && (
          <button
            className="next-deadline"
            onClick={nextDeadline.open}
          >
            <span className="next-deadline-icon">
              <Icon name="clock" size={21} />
            </span>
            <span>
              <small>
                {t("Next deadline")}
                <span>
                  {nextDeadline.date === workspaceDate
                    ? t("Today")
                    : formatDate(nextDeadline.date)}
                  {nextDeadline.time ? ` · ${nextDeadline.time}` : ""}
                </span>
              </small>
              <strong>{nextDeadline.title}</strong>
            </span>
            <Icon name="arrow" size={18} />
          </button>
        )}
        <div className="timeline-toolbar">
          <span>
            <Icon name="calendar" size={16} />
            {t("Your upcoming schedule")}
          </span>
          <label className="deadline-filter">
            <input
              type="checkbox"
              checked={onlyDeadlines}
              onChange={(event) => setOnlyDeadlines(event.target.checked)}
            />
            {t("Deadlines only")}
          </label>
        </div>
        <div className="timeline-groups">
          {periods.map((period) => {
            const group = entries.filter(
              (entry) => timelinePeriod(entry.date, workspaceDate) === period,
            );
            const isCollapsed = collapsed.has(period);
            const groupId = `timeline-${period.toLowerCase().replaceAll(" ", "-")}`;
            return (
              <div
                className={`timeline-group${period === "Today" ? " timeline-today" : ""}`}
                key={period}
              >
                <button
                  className="timeline-group-heading"
                  aria-expanded={!isCollapsed}
                  aria-controls={groupId}
                  onClick={() => toggle(period)}
                >
                  <span className="timeline-node" />
                  <strong>{text(period)}</strong>
                  <span className="timeline-date">
                    {period === "Today"
                      ? formatDate(workspaceDate)
                      : period === "Tomorrow"
                        ? formatDate(addDays(workspaceDate, 1))
                        : period === "Coming up"
                          ? t("Next 7 days")
                          : t("Beyond this week")}
                  </span>
                  <span className="group-count">{group.length}</span>
                  <Icon name={isCollapsed ? "chevron" : "down"} size={14} />
                </button>
                <div id={groupId} hidden={isCollapsed}>
                  <ul className="timeline-list">
                    {group.map((entry) => {
                      if (entry.type === "task")
                        return (
                      <li
                        key={entry.key}
                        className={`timeline-item timeline-task${entry.task.priority === "high" ? " timeline-important" : ""}`}
                      >
                        <span className="timeline-time">
                          {entry.task.dueTime ?? formatDate(entry.task.dueDate!)}
                        </span>
                        <button
                          className="timeline-entry"
                          onClick={() => onOpenTask?.(entry.task)}
                        >
                          <span className="timeline-entry-title">
                            {entry.task.title}
                            <span className="event-tag tag-task">
                              {t("Task due")}
                            </span>
                            {entry.task.priority === "high" && (
                              <span className="event-tag tag-important">
                                {t("Important")}
                              </span>
                            )}
                          </span>
                          <span className="timeline-entry-meta">
                            <Icon name="check" size={12} />
                            {t("Your task")}
                            {period !== "Today" && period !== "Tomorrow" && (
                              <span>
                                · {formatDate(entry.task.dueDate!, { weekday: "short" })}
                              </span>
                            )}
                          </span>
                        </button>
                      </li>
                        );
                      const item = entry.event;
                      return (
                      <li
                        key={entry.key}
                        className={`timeline-item timeline-${item.kind}${conflicts.has(item.id) ? " timeline-conflict" : ""}`}
                      >
                        <span className="timeline-time">
                          {item.time ?? formatDate(item.date)}
                          {item.endTime && <span>{item.endTime}</span>}
                        </span>
                        <button
                          className="timeline-entry"
                          onClick={() => onDetail(timelineDetail(item, locale))}
                        >
                          <span className="timeline-entry-title">
                            {item.title}
                            {conflicts.has(item.id) && (
                              <span className="event-tag tag-conflict">
                                <Icon name="warning" size={12} />
                                {t("Overlap")}
                              </span>
                            )}
                            {item.kind !== "meeting" && (
                              <span className={`event-tag tag-${item.kind}`}>
                                {t(
                                  item.kind === "deadline"
                                    ? "Due"
                                    : "Milestone",
                                )}
                              </span>
                            )}
                          </span>
                          <span className="timeline-entry-meta">
                            {item.location ? (
                              <>
                                <Icon name="location" size={12} />
                                {item.location}
                              </>
                            ) : (
                              <>
                                <Icon
                                  name={
                                    item.kind === "deadline"
                                      ? "clock"
                                      : "projects"
                                  }
                                  size={12}
                                />
                                {t(
                                  item.kind === "deadline"
                                    ? "Deadline"
                                    : "Project milestone",
                                )}
                              </>
                            )}
                            {period !== "Today" && period !== "Tomorrow" && (
                              <span>
                                · {formatDate(item.date, { weekday: "short" })}
                              </span>
                            )}
                          </span>
                        </button>
                      </li>
                      );
                    })}
                  </ul>
                  {group.length === 0 && (
                    <p className="timeline-empty">
                      {t(
                        onlyDeadlines
                          ? "No deadlines in this period."
                          : "No scheduled items.",
                      )}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="panel-footer">
          <span>{t("All times in Berlin · CET")}</span>
        </div>
      </div>
    </section>
  );
}
