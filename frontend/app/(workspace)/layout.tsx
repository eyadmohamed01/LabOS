import type { ReactNode } from "react";
import { WorkspaceShell } from "../../components/layout/WorkspaceShell";
import { LocaleProvider } from "../../components/providers/LocaleProvider";
import { AuthProvider } from "../../components/providers/AuthProvider";
import { RequireAuth } from "../../components/auth/RequireAuth";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <LocaleProvider>
      <AuthProvider>
        <RequireAuth>
          <WorkspaceShell>{children}</WorkspaceShell>
        </RequireAuth>
      </AuthProvider>
    </LocaleProvider>
  );
}
