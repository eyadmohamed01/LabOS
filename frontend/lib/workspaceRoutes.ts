import type { Section } from "../types/dashboard";
import type { DashboardPreview } from "./dashboardPreview";
import type { TranslationKey } from "./i18n";

export const overviewPath = "/overview";
export const tasksPath = "/tasks";
export const profileSettingsPath = "/settings/profile";

export interface WorkspaceRoute {
  id: Section | "profile";
  label: TranslationKey;
  href?: string;
  // Breadcrumb level between "Workspace" and the page title.
  parentLabel?: TranslationKey;
  // Listed among the main sidebar navigation items.
  sidebar: boolean;
  // Shows Quick Capture above the page content.
  quickCapture: boolean;
}

export const workspaceRoutes: WorkspaceRoute[] = [
  { id: "overview", label: "Overview", href: overviewPath, sidebar: true, quickCapture: true },
  { id: "projects", label: "Projects", sidebar: true, quickCapture: true },
  { id: "tasks", label: "Tasks", href: tasksPath, sidebar: true, quickCapture: true },
  { id: "calendar", label: "Calendar", sidebar: true, quickCapture: true },
  { id: "people", label: "People", sidebar: true, quickCapture: true },
  { id: "decisions", label: "Decisions", sidebar: true, quickCapture: true },
  { id: "documents", label: "Documents", sidebar: true, quickCapture: true },
  {
    id: "profile",
    label: "Profile settings",
    parentLabel: "Settings",
    href: profileSettingsPath,
    sidebar: false,
    quickCapture: false,
  },
];

type NavigationRoute = WorkspaceRoute & { id: Section };

export const workspaceNavigation: NavigationRoute[] = workspaceRoutes.filter(
  (route): route is NavigationRoute => route.sidebar && route.id !== "profile",
);

export function findWorkspaceRoute(pathname: string): WorkspaceRoute | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  return workspaceRoutes.find((route) => route.href === path);
}

export function workspaceHref(path: string, preview: DashboardPreview) {
  return preview === "empty" ? `${path}?dashboard=empty` : path;
}
