import type { Metadata } from "next";
import { WorkspaceCalendar } from "../../../components/calendar/WorkspaceCalendar";

export const metadata: Metadata = {
  title: "Calendar · LabOS",
};

export default function CalendarPage() {
  return <WorkspaceCalendar />;
}
