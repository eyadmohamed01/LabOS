import type { ReactNode } from "react";
import { WorkspaceShell } from "../../components/layout/WorkspaceShell";
import { RequireAuth } from "../../components/auth/RequireAuth";

// LocaleProvider and AuthProvider come from the root layout, so one session is
// shared across the guest pages and the workspace. This layout only adds the
// route guard around the authenticated shell.
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth>
      <WorkspaceShell>{children}</WorkspaceShell>
    </RequireAuth>
  );
}
