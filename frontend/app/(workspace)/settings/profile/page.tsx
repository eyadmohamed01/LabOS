import type { Metadata } from "next";
import { ProfileSettings } from "../../../../components/profile/ProfileSettings";

export const metadata: Metadata = {
  title: "Profile settings · LabOS",
};

export default function ProfileSettingsPage() {
  return <ProfileSettings />;
}
