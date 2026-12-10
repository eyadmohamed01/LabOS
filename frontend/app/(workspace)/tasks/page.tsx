import type { Metadata } from "next";
import { WorkspaceTasks } from "../../../components/tasks/WorkspaceTasks";

export const metadata: Metadata = {
  title: "Tasks · LabOS",
};

export default function TasksPage() {
  return <WorkspaceTasks />;
}
