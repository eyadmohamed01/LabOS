"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  addDays,
  eventsOn,
  layoutDay,
  minutesOf,
  monthGrid,
  sameMonth,
  startOfWeek,
  stepAnchor,
  weekDates,
  type CalendarMode,
} from "../../lib/calendar";
import { workspaceTime } from "../../lib/dashboardData";
import { conflictPairs } from "../../lib/dashboardInsights";
import { calendarDeadlines, isOverdue } from "../../lib/tasks";
import type { TimelineItem } from "../../types/dashboard";
import type { Task } from "../../types/tasks";
import { Icon } from "../ui/Icon";
import { useLocale } from "../providers/LocaleProvider";

const HOUR = 48; // px per hour in the time grid
// The grid covers the whole day so early (01:00) and late (23:00) events are placed correctly.
const FIRST_HOUR = 0;
const LAST_HOUR = 24;
const MAX_CHIPS = 3;

const modes: { id: CalendarMode; label: "Month" | "Week" | "Day" | "Agenda" }[] = [
  { id: "month", label: "Month" },
  { id: "week", label: "Week" },
  { id: "day", label: "Day" },
  { id: "agenda", label: "Agenda" },
];

export function CalendarView({
  events,
  tasks,
  me,
  today,
  onOpenEvent,
  onOpenTask,
  onAddEvent,
  onAddTask,
  onSync,
}: {
  events: TimelineItem[];
  tasks: Task[];
  me: string;
  today: string;
  onOpenEvent: (event: TimelineItem) => void;
  onOpenTask: (task: Task) => void;
  onAddEvent: (date: string) => void;
  /** Starts a new task whose deadline is the given day. */
  onAddTask: (date: string) => void;
  /** Opens the "connect / pull calendar events" dialog. */
  onSync: () => void;
}) {
  const { t, formatDate } = useLocale();
  const [mode, setMode] = useState<CalendarMode>("month");
  const [anchor, setAnchor] = useState(today);
  const [showTasks, setShowTasks] = useState(true);
  const gridRef = useRef<HTMLDivElement>(null);

  // The same overlap pairs as Attention, the bell and the Timeline (one rule, see conflictPairs).
  const pairs = useMemo(() => conflictPairs(events, me), [events, me]);
  const conflicts = useMemo(
    () => new Set(pairs.flatMap(({ first, second }) => [first.id, second.id])),
    [pairs],
  );
  const myDeadlines = useMemo(
    () => calendarDeadlines(tasks, events, me, today, workspaceTime),
    [tasks, events, me, today],
  );
  const overdue = useMemo(
    () => myDeadlines.filter((task) => isOverdue(task, today, workspaceTime)),
    [myDeadlines, today],
  );
  const deadlines = showTasks ? myDeadlines : [];
  const isLate = (task: Task) => isOverdue(task, today, workspaceTime);
  const tasksOn = (day: string) =>
    deadlines
      .filter((task) => task.dueDate === day)
      .sort(
        (a, b) =>
          Number(isLate(b)) - Number(isLate(a)) ||
          Number(b.priority === "high") - Number(a.priority === "high") ||
          (a.dueTime ?? "23:59").localeCompare(b.dueTime ?? "23:59"),
      );
  const jumpTo = (day: string, next: CalendarMode = "day") => {
    setAnchor(day);
    setMode(next);
  };
  const spanOf = (event: TimelineItem) =>
    event.endTime
      ? `${event.time}–${event.endTime}`
      : `${event.time} (${t("no end time")})`;
  const todayEvents = eventsOn(events, today);
  const todayDue = deadlines.filter((task) => task.dueDate === today && !isLate(task));
  const nextUp = todayEvents.find((event) => event.time && event.time >= workspaceTime);

  // Scroll the time grid to the morning when it appears.
  useEffect(() => {
    if (mode === "week" || mode === "day")
      gridRef.current?.scrollTo({ top: (8 - FIRST_HOUR) * HOUR });
  }, [mode]);

  const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) =>
    formatDate(day, { day: undefined, month: undefined, ...options });

  const title =
    mode === "month"
      ? dayLabel(anchor, { month: "long", year: "numeric" })
      : mode === "week"
        ? `${formatDate(startOfWeek(anchor))} – ${formatDate(addDays(startOfWeek(anchor), 6), { year: "numeric" })}`
        : mode === "day"
          ? formatDate(anchor, { weekday: "long", year: "numeric", month: "long" })
          : `${formatDate(anchor)} – ${formatDate(addDays(anchor, 29), { year: "numeric" })}`;

  function eventChip(event: TimelineItem, compact = false) {
    const conflict = conflicts.has(event.id);
    return (
      <button
        key={event.id}
        type="button"
        className={`cal-chip cal-${event.kind}${conflict ? " cal-conflict" : ""}`}
        onClick={() => onOpenEvent(event)}
        title={`${event.time ?? t("All day")} · ${event.title}`}
      >
        {conflict && <Icon name="warning" size={11} />}
        {!compact && <span className="cal-chip-time">{event.time ?? ""}</span>}
        <span className="cal-chip-title">{event.title}</span>
      </button>
    );
  }
  const taskChip = (task: Task) => {
    const late = isLate(task);
    const high = task.priority === "high";
    return (
      <button
        key={task.id}
        type="button"
        className={`cal-chip cal-task${late ? " cal-task-overdue" : ""}${high ? " cal-task-important" : ""}`}
        onClick={() => onOpenTask(task)}
        title={`${late ? `${t("Overdue")} · ` : ""}${t("Due")}: ${task.title}`}
      >
        <Icon name={late ? "clock" : "check"} size={11} />
        <span className="cal-chip-time">{task.dueTime ?? ""}</span>
        <span className="cal-chip-title">{task.title}</span>
      </button>
    );
  };

  function dayHeader(day: string) {
    return (
      <button
        type="button"
        className={`cal-day-number${day === today ? " cal-today" : ""}`}
        onClick={() => {
          setAnchor(day);
          setMode("day");
        }}
        aria-label={formatDate(day, { weekday: "long", year: "numeric", month: "long" })}
      >
        {Number(day.slice(8))}
      </button>
    );
  }

  function renderMonth() {
    const weeks = monthGrid(anchor);
    return (
      <div className="cal-month" role="grid" aria-label={title}>
        <div className="cal-weekdays" role="row">
          {weekDates(anchor).map((day) => (
            <span key={day} role="columnheader">
              {dayLabel(day, { weekday: "short" })}
            </span>
          ))}
        </div>
        {weeks.map((week) => (
          <div className="cal-week" role="row" key={week[0]}>
            {week.map((day) => {
              const dayEvents = eventsOn(events, day);
              const dayTasks = tasksOn(day);
              // Overlaps, overdue and high-priority work come first so they never hide under "+N more".
              const entries = [
                ...dayEvents.map((event) => ({
                  key: event.id,
                  urgent: conflicts.has(event.id) ? 0 : 2,
                  node: eventChip(event),
                })),
                ...dayTasks.map((task) => ({
                  key: task.id,
                  urgent: isLate(task) ? 0 : task.priority === "high" ? 1 : 2,
                  node: taskChip(task),
                })),
              ].sort((a, b) => a.urgent - b.urgent);
              return (
                <div
                  key={day}
                  role="gridcell"
                  className={`cal-cell${sameMonth(day, anchor) ? "" : " cal-outside"}${day === today ? " cal-cell-today" : ""}`}
                >
                  {dayHeader(day)}
                  <div className="cal-chips">
                    {entries.slice(0, MAX_CHIPS).map((entry) => entry.node)}
                    {entries.length > MAX_CHIPS && (
                      <button
                        type="button"
                        className="cal-more"
                        onClick={() => {
                          setAnchor(day);
                          setMode("day");
                        }}
                      >
                        {t("{count} more", { count: entries.length - MAX_CHIPS })}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    );
  }

  function renderTimeGrid(days: string[]) {
    const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, i) => FIRST_HOUR + i);
    return (
      <div className="cal-time">
        <div className="cal-time-head" style={{ "--cal-days": days.length } as React.CSSProperties}>
          <span />
          {days.map((day) => (
            <div key={day} className="cal-time-day">
              <span>{dayLabel(day, { weekday: "short" })}</span>
              {dayHeader(day)}
            </div>
          ))}
          <span className="cal-allday-label">{t("All day")}</span>
          {days.map((day) => (
            <div key={day} className="cal-allday">
              {eventsOn(events, day)
                .filter((event) => !event.time)
                .map((event) => eventChip(event, true))}
              {tasksOn(day).map(taskChip)}
            </div>
          ))}
        </div>
        <div className="cal-time-scroll" ref={gridRef}>
          <div
            className="cal-time-body"
            style={
              {
                "--cal-days": days.length,
                height: hours.length * HOUR,
              } as React.CSSProperties
            }
          >
            <div className="cal-hours">
              {hours.map((hour) => (
                <span key={hour} style={{ height: HOUR }}>
                  {`${String(hour).padStart(2, "0")}:00`}
                </span>
              ))}
            </div>
            {days.map((day) => (
              <div key={day} className={`cal-time-column${day === today ? " cal-cell-today" : ""}`}>
                {hours.map((hour) => (
                  <span key={hour} className="cal-hour-line" style={{ height: HOUR }} />
                ))}
                {day === today && (
                  <span
                    className="cal-now"
                    style={{ top: (minutesOf(workspaceTime) / 60) * HOUR }}
                    aria-hidden="true"
                  />
                )}
                {layoutDay(eventsOn(events, day)).map(({ item, start, end, endKnown, lane, lanes }) => {
                  const top = Math.max(0, ((start - FIRST_HOUR * 60) / 60) * HOUR);
                  const bottom = Math.min(
                    hours.length * HOUR,
                    ((end - FIRST_HOUR * 60) / 60) * HOUR,
                  );
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`cal-block cal-${item.kind}${conflicts.has(item.id) ? " cal-conflict" : ""}${endKnown ? "" : " cal-open-end"}`}
                      style={{
                        top,
                        height: Math.max(22, bottom - top),
                        left: `${(lane / lanes) * 100}%`,
                        width: `${100 / lanes}%`,
                      }}
                      onClick={() => onOpenEvent(item)}
                    >
                      <strong>{item.title}</strong>
                      <span>
                        {item.time}
                        {endKnown ? `–${item.endTime}` : ` · ${t("no end time")}`}
                        {item.location ? ` · ${item.location}` : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  function renderAgenda() {
    // Overdue tasks are listed once, on top, whatever day they were due. The days below show the rest.
    const late = deadlines.filter(isLate).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
    const upcoming = (day: string) => tasksOn(day).filter((task) => !isLate(task));
    const days = Array.from({ length: 30 }, (_, i) => addDays(anchor, i)).filter(
      (day) => eventsOn(events, day).length + upcoming(day).length > 0,
    );
    if (days.length === 0 && late.length === 0)
      return <p className="cal-empty">{t("No events or deadlines in this period.")}</p>;
    return (
      <ul className="cal-agenda">
        {late.length > 0 && (
          <li className="cal-agenda-overdue">
            <h3 className="cal-overdue-text">
              {t("Overdue")}
              <span>{late.length}</span>
            </h3>
            <div className="cal-agenda-items">
              {late.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  className="cal-agenda-row cal-task cal-task-overdue"
                  onClick={() => onOpenTask(task)}
                >
                  <span className="cal-agenda-time">{formatDate(task.dueDate!)}</span>
                  <strong>{task.title}</strong>
                  <span className="event-tag tag-overdue">
                    <Icon name="clock" size={12} />
                    {t("Overdue")}
                  </span>
                </button>
              ))}
            </div>
          </li>
        )}
        {days.map((day) => (
          <li key={day}>
            <h3 className={day === today ? "cal-today-text" : ""}>
              {day === today
                ? t("Today")
                : formatDate(day, { weekday: "long" })}
              <span>{formatDate(day, { year: "numeric" })}</span>
            </h3>
            <div className="cal-agenda-items">
              {eventsOn(events, day).map((event) => (
                <button
                  key={event.id}
                  type="button"
                  className={`cal-agenda-row cal-${event.kind}${conflicts.has(event.id) ? " cal-conflict" : ""}`}
                  onClick={() => onOpenEvent(event)}
                >
                  <span className="cal-agenda-time">
                    {event.time
                      ? event.endTime
                        ? `${event.time}–${event.endTime}`
                        : `${event.time} · ${t("no end time")}`
                      : t("All day")}
                  </span>
                  <strong>{event.title}</strong>
                  {event.location && <span className="cal-agenda-place">{event.location}</span>}
                  {conflicts.has(event.id) && (
                    <span className="event-tag tag-conflict">
                      <Icon name="warning" size={12} />
                      {t("Overlap")}
                    </span>
                  )}
                </button>
              ))}
              {upcoming(day).map((task) => (
                <button
                  key={task.id}
                  type="button"
                  className={`cal-agenda-row cal-task${isLate(task) ? " cal-task-overdue" : ""}${task.priority === "high" ? " cal-task-important" : ""}`}
                  onClick={() => onOpenTask(task)}
                >
                  <span className="cal-agenda-time">{task.dueTime ?? t("Due")}</span>
                  <strong>{task.title}</strong>
                  {isLate(task) && (
                    <span className="event-tag tag-overdue">
                      <Icon name="clock" size={12} />
                      {t("Overdue")}
                    </span>
                  )}
                  {!isLate(task) && task.priority === "high" && (
                    <span className="event-tag tag-important">{t("Important")}</span>
                  )}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section className="calendar-view" aria-labelledby="calendar-heading">
      <div className="section-heading">
        <div>
          <h2 id="calendar-heading">
            <span className="section-marker marker-violet" />
            {t("Calendar")}
            <span className="count">{events.length}</span>
          </h2>
          <p>{title}</p>
        </div>
        <div className="cal-add-actions">
          <button type="button" className="button" onClick={onSync}>
            <Icon name="calendar" size={15} />
            {t("Merge calendars")}
          </button>
          <button
            type="button"
            className="button"
            onClick={() => onAddTask(mode === "month" || mode === "agenda" ? today : anchor)}
          >
            {t("Add task")}
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => onAddEvent(mode === "month" || mode === "agenda" ? today : anchor)}
          >
            {t("Add event")}
          </button>
        </div>
      </div>
      <p className="cal-summary">
        <Icon name="calendar" size={15} />
        <span>
          {t("Today: {events} events · {tasks} due", {
            events: todayEvents.length,
            tasks: todayDue.length,
          })}
        </span>
        {nextUp && (
          <button type="button" className="text-button" onClick={() => onOpenEvent(nextUp)}>
            {t("Next: {title} at {time}", { title: nextUp.title, time: nextUp.time ?? "" })}
          </button>
        )}
      </p>
      {(pairs.length > 0 || overdue.length > 0) && (
        <div className="cal-attention" role="region" aria-label={t("Needs your attention")}>
          <strong className="cal-attention-title">
            <Icon name="warning" size={15} />
            {t("Needs your attention")}
          </strong>
          <ul>
            {pairs.map((pair) => (
              <li key={pair.id}>
                <button
                  type="button"
                  className="cal-attention-item"
                  onClick={() => jumpTo(pair.first.date)}
                >
                  <span className="item-status status-calendar">
                    <Icon name="warning" size={12} />
                    {t("Calendar conflict")}
                  </span>
                  <span className="cal-attention-text">
                    {t("{first} overlaps {second}", {
                      first: pair.first.title,
                      second: pair.second.title,
                    })}
                  </span>
                  <small>
                    {formatDate(pair.first.date, { weekday: "short" })} · {spanOf(pair.first)} /{" "}
                    {spanOf(pair.second)}
                  </small>
                </button>
              </li>
            ))}
            {overdue.length > 0 && (
              <li>
                <button
                  type="button"
                  className="cal-attention-item"
                  onClick={() => jumpTo(today, "agenda")}
                >
                  <span className="item-status status-overdue">
                    <Icon name="clock" size={12} />
                    {t("Overdue")}
                  </span>
                  <span className="cal-attention-text">
                    {t("{count} overdue tasks", { count: overdue.length })}
                  </span>
                  <small>{overdue.slice(0, 2).map((task) => task.title).join(" · ")}</small>
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
      <div className="panel calendar-panel">
        <div className="cal-toolbar">
          <div className="cal-nav" role="group" aria-label={t("Calendar navigation")}>
            <button type="button" className="button" onClick={() => setAnchor(today)}>
              {t("Today")}
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={t("Previous")}
              onClick={() => setAnchor(stepAnchor(mode, anchor, -1))}
            >
              <span className="cal-flip">
                <Icon name="chevron" size={16} />
              </span>
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={t("Next")}
              onClick={() => setAnchor(stepAnchor(mode, anchor, 1))}
            >
              <Icon name="chevron" size={16} />
            </button>
          </div>
          <div className="filter-row cal-modes" role="group" aria-label={t("Calendar views")}>
            {modes.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                className={mode === id ? "filter-active" : ""}
                onClick={() => setMode(id)}
              >
                {t(label)}
              </button>
            ))}
          </div>
          <label className="deadline-filter">
            <input
              type="checkbox"
              checked={showTasks}
              onChange={(event) => setShowTasks(event.target.checked)}
            />
            {t("Show task deadlines")}
          </label>
        </div>
        {mode === "month" && renderMonth()}
        {mode === "week" && renderTimeGrid(weekDates(anchor))}
        {mode === "day" && renderTimeGrid([anchor])}
        {mode === "agenda" && renderAgenda()}
        <div className="panel-footer cal-footer">
          <span>{t("All times in Berlin · CET")}</span>
          <span className="cal-legend" aria-label={t("Legend")}>
            <span className="cal-legend-item cal-meeting">{t("Meeting")}</span>
            <span className="cal-legend-item cal-deadline">{t("Deadline")}</span>
            <span className="cal-legend-item cal-milestone">{t("Milestone")}</span>
            <span className="cal-legend-item cal-task">{t("Task")}</span>
            <span className="cal-legend-item cal-conflict">{t("Overlap")}</span>
          </span>
        </div>
      </div>
    </section>
  );
}
