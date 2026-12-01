import Link from "next/link";
import type { DashboardPreview } from "../../lib/dashboardPreview";
import {
  overviewPath,
  profileSettingsPath,
  workspaceHref,
  workspaceNavigation,
  type WorkspaceRoute,
} from "../../lib/workspaceRoutes";
import type { Project } from "../../types/dashboard";
import { workspaceShortName } from "../../lib/dashboardData";
import { formatDisplayName, profileInitials } from "../../lib/profile";
import { Icon } from "../ui/Icon";
import { Avatar } from "../ui/Primitives";
import { useLocale } from "../providers/LocaleProvider";
import { useProfile } from "../providers/ProfileProvider";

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
  section?: WorkspaceRoute["id"];
  preview: DashboardPreview;
  onNavigate: (event: { preventDefault: () => void }, href: string) => void;
  projects: Project[];
  memberCount: number;
  firstUse?: boolean;
}) {
  const { t, text } = useLocale();
  // Links and guarded navigation share the complete URL, so the dashboard preview is kept.
  const overviewHref = workspaceHref(overviewPath, preview);
  const profileHref = workspaceHref(profileSettingsPath, preview);
  const { profile, status } = useProfile();
  const profileActive = section === "profile";
  const displayName = profile ? formatDisplayName(profile) : "";
  return (
    <aside
      className={`sidebar${open ? " sidebar-open" : ""}`}
      aria-label={t("Workspace sidebar")}
      role={open ? "dialog" : undefined}
      aria-modal={open ? true : undefined}
    >
      <div className="brand-row">
        <Link
          href={overviewHref}
          className="brand"
          onNavigate={(event) => onNavigate(event, overviewHref)}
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

          const destination = workspaceHref(href, preview);
          return (
            <Link
              key={id}
              href={destination}
              className={`nav-item${active ? " nav-active" : ""}`}
              aria-current={active ? "page" : undefined}
              onNavigate={(event) => onNavigate(event, destination)}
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
        <Link
          href={profileHref}
          className={`sidebar-profile${profileActive ? " sidebar-profile-active" : ""}`}
          aria-current={profileActive ? "page" : undefined}
          onNavigate={(event) => onNavigate(event, profileHref)}
        >
          {profile ? (
            <Avatar
              name={displayName}
              initials={profileInitials(profile.firstName, profile.lastName)}
              tone="violet"
              imageSrc={profile.avatarUrl}
              decorative
            />
          ) : (
            <span className="avatar avatar-placeholder" aria-hidden="true" />
          )}
          <div>
            <strong>
              <span className="sr-only">{t("Profile settings")}: </span>
              {profile
                ? displayName
                : t(status === "error" ? "Profile unavailable" : "Loading profile…")}
            </strong>
            {/* User-entered profile text is shown as written and never translated. */}
            <span>{profile ? profile.professionalRole : t("Profile settings")}</span>
          </div>
        </Link>
      </div>
    </aside>
  );
}
