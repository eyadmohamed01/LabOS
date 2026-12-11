"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { loginPath } from "../../lib/workspaceRoutes";
import { Icon } from "../ui/Icon";
import { useAuth } from "../providers/AuthProvider";
import { useLocale } from "../providers/LocaleProvider";

// Sits in the sidebar profile row. Revokes the session on the server (best
// effort, handled in the provider) and returns the user to the login page.
export function SignOutButton() {
  const { signOut } = useAuth();
  const { t } = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function handleClick() {
    if (busy) return;
    setBusy(true);
    await signOut();
    router.replace(loginPath);
  }

  return (
    <button
      type="button"
      className="icon-button sidebar-signout"
      onClick={handleClick}
      disabled={busy}
      aria-label={busy ? t("Signing out…") : t("Sign out")}
      title={t("Sign out")}
    >
      <Icon name="logout" size={16} />
    </button>
  );
}
