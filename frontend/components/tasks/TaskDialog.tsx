"use client";

import { useRef, useState, type FormEvent } from "react";
import type { Person, TimelineItem } from "../../types/dashboard";
import type { Task, TaskStatus } from "../../types/tasks";
import { offsetIsCleared } from "../../lib/tasks";
import { Dialog } from "../ui/Dialog";
import { useLocale } from "../providers/LocaleProvider";

const statuses: { id: TaskStatus; label: "Open" | "In progress" | "Completed" | "Cancelled" }[] = [
  { id: "open", label: "Open" },
  { id: "in-progress", label: "In progress" },
  { id: "completed", label: "Completed" },
  { id: "cancelled", label: "Cancelled" },
];

/**
 * Add / edit form for one task. Returns a complete Task; a new task has id "" and the
 * caller assigns the id. `people` is empty in a fresh workspace: the only choice is then "me".
 */
export function TaskDialog({
  task,
  people,
  projects,
  events,
  milestones,
  me,
  today,
  defaultDueDate,
  onSave, saving = false, error = "",
  onClose,
}: {
  task?: Task;
  people: Person[];
  projects: { id: string; name: string }[];
  events: TimelineItem[];
  /** Milestones a task can block (excludes the task being edited). */
  milestones: Task[];
  /** Session user id (the same id used by filters, calendar and alerts). */
  me: string;
  today: string;
  /** Pre-fills the deadline of a NEW task (e.g. the day chosen in the Calendar). */
  defaultDueDate?: string;
  saving?: boolean;
  error?: string;
  onSave: (task: Task) => void;
  onClose: () => void;
}) {
  const { t, formatDate } = useLocale();
  const editing = !!task;
  const titleRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [ownerId, setOwnerId] = useState(task?.ownerId ?? me);
  // The person who assigns the task is also its creator and the one waiting for the result.
  const [assignedById, setAssignedById] = useState(
    task?.requesterId ?? task?.createdById ?? me,
  );
  const [dueDate, setDueDate] = useState(task?.dueDate ?? defaultDueDate ?? "");
  const [dueTime, setDueTime] = useState(task?.dueTime ?? "");
  const [projectId, setProjectId] = useState(task?.projectId ?? "");
  const [priority, setPriority] = useState(task?.priority ?? "normal");
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "open");
  const [eventId, setEventId] = useState(task?.eventId ?? "");
  const [followUp, setFollowUp] = useState(
    task?.followUpAfterDays ? String(task.followUpAfterDays) : "",
  );
  const [lastContact, setLastContact] = useState(task?.lastContactDate ?? "");
  const [milestone, setMilestone] = useState(!!task?.milestone);
  const [blocksId, setBlocksId] = useState(task?.blocksId ?? "");

  // The workspace always has at least the signed-in user, so owner and assigner are never blank.
  const choices = people.map((person) => ({ id: person.id, name: person.name }));

  function chooseEvent(id: string) {
    setEventId(id);
    const event = events.find((item) => item.id === id);
    if (event && !dueDate) {
      setDueDate(event.date);
      if (event.time) setDueTime(event.time);
    }
  }

  // §19: editing a derived deadline, or choosing another linked event, turns the task into an absolute one.
  // ONE condition decides both the warning and whether the offset survives the save.
  const offsetWillBeCleared = offsetIsCleared(task, { dueDate, dueTime, eventId });
  const keepOffset = !!task?.offset && !offsetWillBeCleared;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    onSave({
      ...task,
      id: task?.id ?? "",
      title: title.trim(),
      description: description.trim(),
      ownerId,
      createdById: assignedById || undefined,
      // Assigning to someone else means waiting for them; assigning to yourself is a personal task.
      requesterId:
        assignedById && assignedById !== ownerId ? assignedById : undefined,
      dueDate: dueDate || undefined,
      dueTime: dueDate && dueTime ? dueTime : undefined,
      projectId: projectId || undefined,
      eventId: eventId || undefined,
      offset: keepOffset ? task?.offset : undefined,
      priority: priority as Task["priority"],
      status,
      followUpAfterDays: followUp ? Math.max(1, Number(followUp)) : undefined,
      lastContactDate: lastContact || undefined,
      milestone: milestone || undefined,
      blocksId: blocksId || undefined,
      createdDate: task?.createdDate ?? today,
      source: task?.source ?? "manual",
    });
  }

  return (
    <Dialog
      className="task-dialog"
      title={t(editing ? "Edit task" : "Add task")}
      eyebrow={t("Task")}
      onClose={onClose}
      initialFocus={titleRef}
    >
      <form className="task-form" onSubmit={submit}>
        {error && <p role="alert" className="auth-error">{error}</p>}
        <label className="field field-wide">
          <span>{t("Title")}</span>
          <input
            ref={titleRef}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={240}
            required
            autoComplete="off"
            placeholder={t("What needs to be done?")}
          />
        </label>
        <label className="field field-wide">
          <span>{t("Description")}</span>
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            maxLength={2000}
          />
        </label>
        <label className="field">
          <span>{t("Assigned to")}</span>
          <select value={ownerId} onChange={(event) => setOwnerId(event.target.value)}>
            {choices.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("Assigned by")}</span>
          <select
            value={assignedById}
            onChange={(event) => setAssignedById(event.target.value)}
          >
            {choices.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("Project")}</span>
          <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">{t("No project")}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("Due date")}</span>
          <input
            type="date"
            value={dueDate}
            onChange={(event) => setDueDate(event.target.value)}
          />
        </label>
        <label className="field">
          <span>{t("Due time")}</span>
          <input
            type="time"
            value={dueTime}
            disabled={!dueDate}
            onChange={(event) => setDueTime(event.target.value)}
          />
        </label>
        {offsetWillBeCleared && (
          <p className="field-error field-wide" role="status">
            {t(
              "Changing the deadline or the linked event removes the event-relative offset.",
            )}
          </p>
        )}
        <label className="field">
          <span>{t("Priority")}</span>
          <select value={priority} onChange={(event) => setPriority(event.target.value as typeof priority)}>
            <option value="high">{t("high")}</option>
            <option value="normal">{t("normal")}</option>
            <option value="low">{t("low")}</option>
          </select>
        </label>
        {editing && (
          <label className="field">
            <span>{t("Status")}</span>
            <select value={status} onChange={(event) => setStatus(event.target.value as TaskStatus)}>
              {statuses.map(({ id, label }) => (
                <option key={id} value={id}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
        )}

        <details className="task-form-more field-wide">
          <summary>{t("More details")}</summary>
          <div className="task-form-grid">
            {events.length > 0 && (
              <label className="field field-wide">
                <span>{t("Linked event")}</span>
                <select value={eventId} onChange={(event) => chooseEvent(event.target.value)}>
                  <option value="">{t("No linked event")}</option>
                  {events.map((item) => (
                    <option key={item.id} value={item.id}>
                      {formatDate(item.date)} · {item.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              <span>{t("Follow up after (working days)")}</span>
              <input
                type="number"
                min={1}
                max={60}
                value={followUp}
                placeholder="5"
                onChange={(event) => setFollowUp(event.target.value)}
              />
            </label>
            <label className="field">
              <span>{t("Last contact")}</span>
              <input
                type="date"
                value={lastContact}
                onChange={(event) => setLastContact(event.target.value)}
              />
            </label>
            <label className="field field-check">
              <input
                type="checkbox"
                checked={milestone}
                onChange={(event) => setMilestone(event.target.checked)}
              />
              <span>{t("This task is a milestone")}</span>
            </label>
            {milestones.length > 0 && (
              <label className="field">
                <span>{t("Blocks milestone")}</span>
                <select value={blocksId} onChange={(event) => setBlocksId(event.target.value)}>
                  <option value="">{t("Nothing")}</option>
                  {milestones.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </details>

        <div className="dialog-actions field-wide">
          <button type="button" className="button" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="submit" className="button button-primary" disabled={saving || !title.trim()}>
            {t(editing ? "Save changes" : "Add task")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
