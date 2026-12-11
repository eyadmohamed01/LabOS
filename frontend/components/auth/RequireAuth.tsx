"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { loginPath } from "../../lib/workspaceRoutes";
import { useAuth } from "../providers/AuthProvider";
import { useLocale } from "../providers/LocaleProvider";

// Gates protected pages. The shell stays closed until the session is verified:
// "loading"/"verifying" show a spinner, "error" offers a retry, and
// "unauthenticated" redirects to login. Only "authenticated" renders the app.
// The backend still checks the bearer token on its own routes, so this guard
// is a navigation convenience, not the security boundary.
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, retryVerification } = useAuth();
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

  // A recoverable verification failure: keep the shell closed and let the user
  // retry rather than opening the workspace with an unverified identity.
  if (status === "error") {
    return (
      <div className="auth-loading" role="alert">
        <div className="auth-connection-error">
          <p>{t("Could not verify your session.")}</p>
          <button
            type="button"
            className="button button-primary"
            onClick={retryVerification}
          >
            {t("Try again")}
          </button>
        </div>
      </div>
    );
  }

  // "loading" (reading storage), "verifying" (confirming with the backend) and
  // "unauthenticated" (about to redirect) all show the quiet placeholder so
  // protected content never flashes before verification completes.
  return (
    <div className="auth-loading" role="status" aria-live="polite">
      <span className="auth-loading-spinner" aria-hidden="true" />
      <span className="sr-only">{t("Loading…")}</span>
    </div>
  );
}
