"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { workspaceDate } from "../../lib/dashboardData";
import { readDashboardPreview, type DashboardPreview } from "../../lib/dashboardPreview";
import { workspaceNavigation } from "../../lib/workspaceRoutes";
import { QuickCapture } from "../overview/QuickCapture";
import { useLocale } from "../providers/LocaleProvider";
import { useWorkspace, WorkspaceProvider } from "../providers/WorkspaceProvider";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { WorkspaceOverlays } from "./WorkspaceOverlays";

type Overlay = "search" | "notifications" | "navigation" | null;

export function WorkspaceShell({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === "development")
    return <DevelopmentWorkspace>{children}</DevelopmentWorkspace>;

  return (
    <WorkspaceProvider preview="populated">
      <WorkspaceFrame>{children}</WorkspaceFrame>
    </WorkspaceProvider>
  );
}

function DevelopmentWorkspace({ children }: { children: ReactNode }) {
  const searchParams = useSearchParams();
  const preview = readDashboardPreview(searchParams.toString(), true);

  return (
    <WorkspaceProvider preview={preview}>
      <WorkspaceFrame>{children}</WorkspaceFrame>
    </WorkspaceProvider>
  );
}

function WorkspaceFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const route = workspaceNavigation.find((entry) => entry.href === pathname);
  const { t, formatDate } = useLocale();
  const {
    firstUse,
    preview,
    activeProjects,
    workspacePeople,
    unresolvedCount,
    detail,
    closeDetail,
    eventForm,
    closeEventForm,
    openProject,
    captureRef,
    capture,
    focusCapture,
    dismissNotice,
  } = useWorkspace();

  const [overlay, setOverlay] = useState<Overlay>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const previousPath = useRef(pathname);
  const navigationOpen = overlay === "navigation";
  const pageTitle = t(route?.label ?? "Workspace");

  useEffect(() => {
    document.title = `${pageTitle} · LabOS`;
  }, [pageTitle, pathname]);

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    setOverlay(null);
    closeDetail();
    closeEventForm();
    const frame = requestAnimationFrame(() =>
      headingRef.current?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(frame);
  }, [pathname, closeDetail, closeEventForm]);

  function changePreview(next: DashboardPreview) {
    setOverlay(null);
    closeDetail();
    closeEventForm();
    dismissNotice();
    const url = new URL(window.location.href);
    if (next === "empty") url.searchParams.set("dashboard", "empty");
    else url.searchParams.delete("dashboard");
    window.history.replaceState(null, "", url);
  }

  function onNavigate(href: string) {
    setOverlay(null);
    if (href !== pathname) return;
    requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const closeNavigation = useCallback(() => {
    setOverlay(null);
    requestAnimationFrame(() => menuRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!navigationOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sidebarRef.current
      ?.querySelector<HTMLButtonElement>(".mobile-close")
      ?.focus();
    const desktop = window.matchMedia("(min-width: 761px)");
    const onResize = () => {
      if (desktop.matches) setOverlay(null);
    };
    desktop.addEventListener("change", onResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      desktop.removeEventListener("change", onResize);
    };
  }, [navigationOpen]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && navigationOpen) {
        closeNavigation();
        return;
      }
      if (event.key === "Tab" && navigationOpen) {
        const controls = Array.from(
          sidebarRef.current?.querySelectorAll<HTMLElement>(
            "a[href], button:not(:disabled)",
          ) ?? [],
        );
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.matches("input, textarea, select") || target.isContentEditable)
      )
        return;
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        overlay ||
        detail ||
        eventForm
      )
        return;
      if (event.key === "/") {
        event.preventDefault();
        setOverlay("search");
      }
      if (event.key.toLowerCase() === "n" && captureRef.current) {
        event.preventDefault();
        focusCapture();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [
    overlay,
    detail,
    eventForm,
    navigationOpen,
    closeNavigation,
    captureRef,
    focusCapture,
  ]);

  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          headingRef.current?.focus();
        }}
      >
        {t("Skip to content")}
      </a>
      {navigationOpen && (
        <button
          className="navigation-backdrop"
          aria-label={t("Close navigation")}
          onClick={closeNavigation}
          tabIndex={-1}
        />
      )}
      <div ref={sidebarRef}>
        <Sidebar
          open={navigationOpen}
          attentionCount={unresolvedCount}
          projects={activeProjects}
          memberCount={workspacePeople.length}
          firstUse={firstUse}
          onProject={(id) => {
            setOverlay(null);
            openProject(id);
          }}
          onClose={closeNavigation}
          section={route?.id}
          preview={preview}
          onNavigate={onNavigate}
        />
      </div>
      <div className="main-shell" inert={navigationOpen}>
        <TopBar
          pageTitle={pageTitle}
          menuRef={menuRef}
          navigationOpen={navigationOpen}
          hasNotifications={unresolvedCount > 0}
          onOpenNavigation={() => setOverlay("navigation")}
          onOpenSearch={() => setOverlay("search")}
          onOpenNotifications={() => setOverlay("notifications")}
        />
        <main id="main-content" className="dashboard-main">
          <div className="page-heading">
            <h1 ref={headingRef} tabIndex={-1}>
              {pageTitle}
            </h1>
            <time dateTime={workspaceDate}>
              {formatDate(workspaceDate, {
                weekday: "long",
                month: "long",
                year: "numeric",
              })}
            </time>
          </div>
          {process.env.NODE_ENV === "development" && (
            <div className="dashboard-preview-control">
              <span>{t("Development preview")}</span>
              <label>
                <span className="sr-only">{t("Dashboard preview")}</span>
                <select
                  value={preview}
                  onChange={(event) =>
                    changePreview(
                      event.target.value === "empty" ? "empty" : "populated",
                    )
                  }
                >
                  <option value="populated">{t("Populated Dashboard")}</option>
                  <option value="empty">{t("Empty Dashboard")}</option>
                </select>
              </label>
            </div>
          )}
          {firstUse && route?.id === "overview" && (
            <div className="first-use-intro">
              <h2>{t("Set up your workspace")}</h2>
              <p>
                {t(
                  "Start with a task. Projects and calendar connections can be added when those features become available.",
                )}
              </p>
            </div>
          )}
          {route && (
            <QuickCapture
              key={preview}
              projects={activeProjects}
              inputRef={captureRef}
              onCapture={capture}
            />
          )}
          {children}
          <footer className="workspace-footer">
            <span className="footer-brand">LabOS</span>
            <span>
              {t(
                firstUse
                  ? "Preview workspace · Changes reset on refresh"
                  : "Sample data · Changes reset on refresh",
              )}
            </span>
          </footer>
        </main>
      </div>
      <WorkspaceOverlays
        panel={overlay === "navigation" ? null : overlay}
        onClosePanel={() => setOverlay(null)}
      />
    </div>
  );
}
