"use client";

import type { RefObject } from "react";
import { useLocale } from "../providers/LocaleProvider";
import { Icon } from "../ui/Icon";
import { ThemeToggle } from "./ThemeToggle";

export function TopBar({
  pageTitle,
  parentLabel,
  menuRef,
  navigationOpen,
  hasNotifications,
  onOpenNavigation,
  onOpenSearch,
  onOpenNotifications,
}: {
  pageTitle: string;
  parentLabel?: string;
  menuRef: RefObject<HTMLButtonElement | null>;
  navigationOpen: boolean;
  hasNotifications: boolean;
  onOpenNavigation: () => void;
  onOpenSearch: () => void;
  onOpenNotifications: () => void;
}) {
  const { locale, setLocale, t } = useLocale();

  return (
    <header className="topbar">
      <div className="breadcrumb">
        <button
          ref={menuRef}
          className="icon-button mobile-menu"
          onClick={onOpenNavigation}
          aria-label={t("Open navigation")}
          aria-expanded={navigationOpen}
        >
          <Icon name="menu" />
        </button>
        <span className="breadcrumb-workspace">{t("Workspace")}</span>
        <Icon name="chevron" size={13} />
        {parentLabel && (
          <>
            <span className="breadcrumb-workspace">{parentLabel}</span>
            <Icon name="chevron" size={13} />
          </>
        )}
        <span>{pageTitle}</span>
      </div>
      <div className="topbar-controls">
        <button
          className="search-trigger"
          onClick={onOpenSearch}
          aria-label={t("Search workspace")}
        >
          <Icon name="search" size={17} />
          <span>{t("Search workspace…")}</span>
          <kbd>/</kbd>
        </button>
        <label className="locale-control">
          <span className="sr-only">{t("Interface language")}</span>
          <select
            value={locale}
            onChange={(event) =>
              setLocale(event.target.value === "de" ? "de" : "en")
            }
          >
            <option value="en">EN</option>
            <option value="de">DE</option>
          </select>
        </label>
        <ThemeToggle />
        <button
          className="icon-button notification-button"
          onClick={onOpenNotifications}
          aria-label={t("View attention items")}
        >
          <Icon name="bell" size={20} />
          {hasNotifications && <span className="notification-dot" />}
        </button>
      </div>
    </header>
  );
}
