import type { ReactNode } from "react";
import { WorkspaceShell } from "../../components/layout/WorkspaceShell";
import { LocaleProvider } from "../../components/providers/LocaleProvider";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <LocaleProvider>
      <WorkspaceShell>{children}</WorkspaceShell>
    </LocaleProvider>
  );
}
