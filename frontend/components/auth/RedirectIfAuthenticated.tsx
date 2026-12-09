"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { overviewPath } from "../../lib/workspaceRoutes";
import { useAuth } from "../providers/AuthProvider";
import { useLocale } from "../providers/LocaleProvider";

// Wraps the guest pages (login, register). A signed-in user has no reason to
// see them, so they are sent into the app. While the stored session is being
// read it shows the same quiet placeholder as the protected guard, which
// avoids flashing the form to a user who is about to be redirected.
export function RedirectIfAuthenticated({
  children,
}: {
  children: ReactNode;
}) {
  const { status } = useAuth();
  const { t } = useLocale();
  const router = useRouter();

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(overviewPath);
    }
  }, [status, router]);

  if (status === "unauthenticated") {
    return <>{children}</>;
  }

  return (
    <div className="auth-loading" role="status" aria-live="polite">
      <span className="auth-loading-spinner" aria-hidden="true" />
      <span className="sr-only">{t("Loading…")}</span>
    </div>
  );
}
