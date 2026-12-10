"use client";

import type { ReactNode } from "react";
import { useLocale } from "../providers/LocaleProvider";

// Shared shell for every guest page (login now, register/forgot-password later).
// The form sits on one half of the screen; the other half is a decorative panel
// that can later hold a background image in place of the accent fill.
export function AuthLayout({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  return (
    <div className="auth-screen">
      <section className="auth-panel">
        <div className="auth-panel-inner">{children}</div>
      </section>
      <aside className="auth-aside" aria-hidden="true">
        <div className="auth-aside-brand">
          <span className="brand-mark">
            <span />
            <span />
            <span />
            <span />
          </span>
          <span className="auth-aside-wordmark">
            LabOS<span className="brand-period">.</span>
          </span>
        </div>
        <p className="auth-aside-tagline">
          {t("Operational workspace for university research groups.")}
        </p>
      </aside>
    </div>
  );
}
