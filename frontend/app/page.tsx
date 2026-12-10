import { redirect } from "next/navigation";
import { readDashboardPreview } from "../lib/dashboardPreview";
import { overviewPath, workspaceHref } from "../lib/workspaceRoutes";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ dashboard?: string | string[] }>;
}) {
  const development = process.env.NODE_ENV === "development";
  const params = development ? await searchParams : {};
  const query =
    typeof params.dashboard === "string"
      ? new URLSearchParams({ dashboard: params.dashboard }).toString()
      : "";
  redirect(workspaceHref(overviewPath, readDashboardPreview(query, development)));
}
