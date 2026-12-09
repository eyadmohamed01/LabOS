"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { loginPath } from "../../lib/workspaceRoutes";
import { useAuth } from "../providers/AuthProvider";
import { useLocale } from "../providers/LocaleProvider";

// Gates protected pages. While the persisted session is being read it shows a
// minimal loading state; without a token it redirects to login; with one it
// renders the app. The backend still checks the bearer token on its own
// routes, so this guard is a navigation convenience, not the security boundary.
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { t } = useLocale();
  const router = useRouter();

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace(loginPath);
    }
  }, [status, router]);

  if (status === "authenticated") {
    return <>{children}</>;
  }

  // "loading" (reading storage) and "unauthenticated" (about to redirect) both
  // show the same quiet placeholder to avoid flashing protected content.
  return (
    <div className="auth-loading" role="status" aria-live="polite">
      <span className="auth-loading-spinner" aria-hidden="true" />
      <span className="sr-only">{t("Loading…")}</span>
    </div>
  );
}
