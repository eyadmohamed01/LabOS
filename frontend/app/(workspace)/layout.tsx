import type { ReactNode } from "react";
import { WorkspaceShell } from "../../components/layout/WorkspaceShell";
import { LocaleProvider } from "../../components/providers/LocaleProvider";
import { NavigationGuardProvider } from "../../components/providers/NavigationGuardProvider";
import { ProfileProvider } from "../../components/providers/ProfileProvider";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <LocaleProvider>
      <ProfileProvider>
        <NavigationGuardProvider>
          <WorkspaceShell>{children}</WorkspaceShell>
        </NavigationGuardProvider>
      </ProfileProvider>
    </LocaleProvider>
  );
}
