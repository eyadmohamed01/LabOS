import { useLocale } from "../providers/LocaleProvider";
import type { Project } from "../../types/dashboard";
import type { Task } from "../../types/tasks";
import { useWorkspace } from "../providers/WorkspaceProvider";
import { projectCounts } from "../../lib/tasks";
import { Icon } from "../ui/Icon";
import { AvatarGroup } from "../ui/Primitives";

export function ActiveProjects({
  projects,
  onProject,
  tasks,
}: {
  projects: Project[];
  onProject: (id: string) => void;
  tasks: Task[];
}) {
  const { t, formatDate } = useLocale();
  const { overview, referenceDate, referenceTime } = useWorkspace();

  return (
    <section className="active-projects" aria-labelledby="projects-heading">
      <div className="section-heading">
        <div>
          <h2 id="projects-heading">
            {t("Active projects")}
            <span className="count">{overview?.activeProjects.total ?? projects.length}</span>
          </h2>
        </div>
      </div>
      <div className="project-grid">
        {projects.map((project) => {
          const saved = overview?.activeProjects.items.find((row) => row.id === project.id);
          const counts = saved ? { open: saved.openTasks, overdue: saved.overdueTasks }
            : projectCounts(project.id, tasks, referenceDate, referenceTime);
          return (
            <article key={project.id} className="panel project-card">
              <div className="project-card-top">
                <span className={`project-code tone-${project.tone}`}>
                  {project.code}
                </span>
                <span
                  className={`project-status${project.status === "Needs attention" ? " project-status-warning" : ""}`}
                >
                  <span />
                  {t(project.status)}
                </span>
              </div>
              <h3>
                <button onClick={() => onProject(project.id)}>
                  {project.name}
                  <Icon name="chevron" size={16} />
                </button>
              </h3>
              <p>{project.discipline}</p>
              <div className="project-phase">
                <span>{t("Phase")}</span>
                <strong>{project.phase}</strong>
              </div>
              <div className="project-next">
                <span>{t("Next milestone")}</span>
                <strong>{project.nextMilestone || "—"}</strong>
              </div>
              <div className="project-task-counts">
                <span>{counts.open === null ? "—" : t("{count} open", { count: counts.open })}</span>
                {counts.overdue !== null && counts.overdue > 0 && (
                  <span className="project-overdue">
                    {t("{count} overdue", { count: counts.overdue })}
                  </span>
                )}
              </div>
              <div className="project-card-footer">
                <AvatarGroup ids={project.memberIds} />
                <span>
                  <Icon name="calendar" size={13} />
                  {project.dueDate ? formatDate(project.dueDate) : "—"}
                </span>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
