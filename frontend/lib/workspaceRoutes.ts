import type { Section } from "../types/dashboard";
import type { DashboardPreview } from "./dashboardPreview";
import type { TranslationKey } from "./i18n";

export const overviewPath = "/overview";
export const tasksPath = "/tasks";
export const calendarPath = "/calendar";

// Guest (unauthenticated) routes. Register and forgot-password follow later.
export const loginPath = "/login";
export const registerPath = "/register";

export const workspaceNavigation: {
  id: Section;
  label: TranslationKey;
  href?: string;
}[] = [
  { id: "overview", label: "Overview", href: overviewPath },
  { id: "projects", label: "Projects" },
  { id: "tasks", label: "Tasks", href: tasksPath },
  { id: "calendar", label: "Calendar", href: calendarPath },
  { id: "people", label: "People" },
  { id: "decisions", label: "Decisions" },
  { id: "documents", label: "Documents" },
];

export function workspaceHref(path: string, preview: DashboardPreview) {
  return preview === "empty" ? `${path}?dashboard=empty` : path;
}
