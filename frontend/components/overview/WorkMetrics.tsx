import type { Person, TimelineItem } from "../../types/dashboard";
import type { Task } from "../../types/tasks";
import type { OverviewProjection } from "../../lib/workspaceApi";
import { isActive, taskMetrics } from "../../lib/tasks";
import { useLocale } from "../providers/LocaleProvider";
import { Avatar } from "../ui/Primitives";
import { Icon, type IconName } from "../ui/Icon";
import type { TranslationKey } from "../../lib/i18n";

/** Both components count from the FULL task list (Overview items, workspace tasks and edits). */
export function WorkMetrics({
  tasks,
  schedule,
  referenceDate, projection, sessionCaptured = 0, sessionResolved = 0,
}: {
  tasks: Task[];
  schedule: TimelineItem[];
  referenceDate: string;
  projection?: OverviewProjection["metrics"];
  sessionCaptured?: number;
  sessionResolved?: number;
}) {
  const { t } = useLocale();
  const metrics = taskMetrics(tasks, schedule, referenceDate);
  const cells: {
    label: TranslationKey;
    value: number | string;
    hint: TranslationKey;
    icon: IconName;
    tone: string;
  }[] = [
    {
      label: "Open tasks",
      value: projection ? projection.openTasks ?? "—" : metrics.open,
      hint: "Current workspace",
      icon: "tasks",
      tone: "violet",
    },
    {
      label: "Resolved",
      value: projection ? sessionResolved : metrics.resolved,
      hint: "This session",
      icon: "check",
      tone: "sage",
    },
    {
      label: "Captured",
      value: projection ? sessionCaptured : metrics.captured,
      hint: "This session",
      icon: "plus",
      tone: "blue",
    },
    {
      label: "Deadlines",
      value: projection ? projection.deadlinesNext7Days ?? "—" : metrics.deadlines,
      hint: "Next 7 days",
      icon: "calendar",
      tone: "amber",
    },
  ];
  return (
    <section aria-label={t("Workspace metrics")} className="metrics-strip">
      <dl>
        {cells.map((cell) => (
          <div key={cell.label} className="metric-cell">
            <span className={`metric-icon tone-${cell.tone}`}>
              <Icon name={cell.icon} size={20} />
            </span>
            <div>
              <dt>{t(cell.label)}</dt>
              <dd>
                <strong key={cell.value} className="metric-value">
                  {cell.value}
                </strong>
                <span>{t(cell.hint)}</span>
              </dd>
            </div>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function WorkInsights({
  tasks: all,
  people,
  projection,
}: {
  tasks: Task[];
  /** Workspace members for the assignee chart. */
  people: Person[];
  projection?: OverviewProjection["metrics"];
}) {
  const { t } = useLocale();
  const tasks = all.filter(isActive);
  const resolved = all.length - tasks.length;
  const total = all.length;
  const priorities = ["high", "normal", "low"] as const;
  const assignments = people.map((person) => ({
    person,
    count: projection?.openByAssignee
      ? projection.openByAssignee.find((row) => row.ownerId === person.id)?.count ?? 0
      : tasks.filter((item) => item.ownerId === person.id).length,
  }));
  const max = Math.max(1, ...assignments.map(({ count }) => count));
  return (
    <section className="work-insights" aria-label={t("Work overview")}>
      <div className="panel status-overview">
        <div className="insight-heading">
          <h2>{t("Task status")}</h2>
          <span>{t("{count} tasks", { count: total })}</span>
        </div>
        <div className="status-counts">
          <div>
            <span className="status-key key-open" />
            {t("Open")}
            <strong>{tasks.length}</strong>
          </div>
          <div>
            <span className="status-key key-resolved" />
            {t("Resolved")}
            <strong>{resolved}</strong>
          </div>
        </div>
        <div className="task-distribution" aria-hidden="true">
          {tasks.length > 0 && (
            <span
              className="distribution-open"
              style={{ flex: tasks.length }}
            />
          )}
          {resolved > 0 && (
            <span
              className="distribution-resolved"
              style={{ flex: resolved }}
            />
          )}
        </div>
        <h3>{t("Open tasks by priority")}</h3>
        <dl className="priority-counts">
          {priorities.map((priority) => (
            <div key={priority}>
              <dt>
                <span className={`priority-dot priority-${priority}`} />
                {t(priority)}
              </dt>
              <dd>
                {
                  projection ? projection.openByPriority?.[priority] ?? "—"
                    : tasks.filter((item) => (item.priority ?? "normal") === priority).length
                }
              </dd>
            </div>
          ))}
        </dl>
        <p className="chart-note">
          {t("Calendar warnings are counted separately.")}
        </p>
      </div>
      <div className="panel assignee-overview">
        <div className="insight-heading">
          <h2>{t("Open tasks by assignee")}</h2>
          <Icon name="people" size={17} />
        </div>
        <ul className="assignee-chart">
          {assignments.map(({ person, count }) => (
            <li key={person.id}>
              <span className="assignee-name">
                <Avatar personId={person.id} small />
                <span>{person.name}</span>
              </span>
              <span className="assignee-track" aria-hidden="true">
                <span style={{ width: `${(count / max) * 100}%` }} />
              </span>
              <strong>{count}</strong>
            </li>
          ))}
        </ul>
        <p className="chart-note">
          {t("Task counts, not an estimate of capacity.")}
        </p>
      </div>
    </section>
  );
}
