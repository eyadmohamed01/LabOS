import Link from "next/link";
import type { DashboardPreview } from "../../lib/dashboardPreview";
import { overviewPath, workspaceHref, workspaceNavigation } from "../../lib/workspaceRoutes";
import type { Project, Section } from "../../types/dashboard";
import { currentUserId, workspaceShortName } from "../../lib/dashboardData";
import { getPerson } from "../../lib/dashboard";
import { Icon } from "../ui/Icon";
import { Avatar } from "../ui/Primitives";
import { useLocale } from "../providers/LocaleProvider";
import { useAuth } from "../providers/AuthProvider";
import { SignOutButton } from "../auth/SignOutButton";

export function Sidebar({
  open,
  attentionCount,
  onProject,
  onClose,
  section,
  preview,
  onNavigate,
  projects,
  memberCount,
  firstUse = false,
}: {
  open: boolean;
  attentionCount: number;
  onProject: (id: string) => void;
  onClose: () => void;
  section?: Section;
  preview: DashboardPreview;
  onNavigate: (href: string) => void;
  projects: Project[];
  memberCount: number;
  firstUse?: boolean;
}) {
  const { t, text } = useLocale();
  const { user } = useAuth();
  const currentUser = getPerson(currentUserId);
  // Prefer the signed-in user's own details once the session has loaded them,
  // and fall back to the sample identity while `user` is still null (e.g. an
  // offline restore) or in the first-use preview. This only swaps the display
  // values; the surrounding first-use/mock structure is untouched.
  const signedInName = user?.email ?? null;
  return (
    <aside
      className={`sidebar${open ? " sidebar-open" : ""}`}
      aria-label={t("Workspace sidebar")}
      role={open ? "dialog" : undefined}
      aria-modal={open ? true : undefined}
    >
      <div className="brand-row">
        <Link
          href={workspaceHref(overviewPath, preview)}
          className="brand"
          onNavigate={() => onNavigate(overviewPath)}
          aria-label={t("LabOS overview")}
        >
          <span className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </span>
          <span>
            Lab<span className="brand-accent">OS</span>
            <span className="brand-period">.</span>
          </span>
        </Link>
        <button
          className="icon-button mobile-close"
          onClick={onClose}
          aria-label={t("Close navigation")}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="workspace-identity">
        <span className="workspace-monogram">LO</span>
        <div>
          <strong>{text(workspaceShortName)}</strong>
          <span>{t("Research workspace")}</span>
        </div>
      </div>
      <p className="sidebar-label">{t("WORKSPACE")}</p>
      <nav aria-label={t("Main navigation")}>
        {workspaceNavigation.map(({ id, label, href }) => {
          const active = id === section;
          if (!href)
            return (
              <button
                key={id}
                type="button"
                className="nav-item nav-disabled"
                title={t("Not available in this preview")}
                disabled
              >
                <Icon name={id} size={19} />
                <span>{t(label)}</span>
              </button>
            );

          return (
            <Link
              key={id}
              href={workspaceHref(href, preview)}
              className={`nav-item${active ? " nav-active" : ""}`}
              aria-current={active ? "page" : undefined}
              onNavigate={() => onNavigate(href)}
            >
              <Icon name={id} size={19} />
              <span>{t(label)}</span>
              {id === "tasks" && (
                <span className="nav-count">{attentionCount}</span>
              )}
            </Link>
          );
        })}
      </nav>
      <div className="sidebar-project-heading">
        <p className="sidebar-label">{t("YOUR PROJECTS")}</p>
        <span>{projects.length}</span>
      </div>
      <nav aria-label={t("Project shortcuts")} className="project-shortcuts">
        {projects.length === 0 && (
          <p className="sidebar-empty-projects">{t("No projects yet")}</p>
        )}
        {projects.map((project) => (
          <button key={project.id} onClick={() => onProject(project.id)}>
            <span className={`project-dot tone-${project.tone}`} />
            <span>{project.name}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-note">
          <Icon name="projects" size={18} />
          <p>
            {firstUse
              ? t("No projects yet")
              : t("{projects} projects · {people} members", {
                  projects: projects.length,
                  people: memberCount,
                })}
          </p>
        </div>
        <div className="sidebar-profile">
          {firstUse ? (
            <span className="avatar tone-violet" aria-label={t("Professor")}>
              P
            </span>
          ) : signedInName ? (
            <span className="avatar tone-violet" aria-label={signedInName}>
              {signedInName.charAt(0).toUpperCase()}
            </span>
          ) : (
            <Avatar personId={currentUserId} />
          )}
          <div>
            <strong>
              {firstUse
                ? t("Professor")
                : (signedInName ?? currentUser?.name)}
            </strong>
            <span>
              {firstUse
                ? t("Your workspace")
                : signedInName
                  ? t("Signed in")
                  : text(currentUser?.role ?? "")}
            </span>
          </div>
          <SignOutButton />
        </div>
      </div>
    </aside>
  );
}
