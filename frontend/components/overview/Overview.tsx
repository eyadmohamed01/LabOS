"use client";

import { workspaceDate } from "../../lib/dashboardData";
import { useWorkspace } from "../providers/WorkspaceProvider";
import { ActiveProjects } from "./ActiveProjects";
import { AttentionPanel } from "./AttentionPanel";
import { EmptyDashboard } from "./EmptyDashboard";
import { TimelinePanel } from "./TimelinePanel";
import { WorkInsights, WorkMetrics } from "./WorkMetrics";

export function Overview() {
  const {
    firstUse,
    items,
    completedIds,
    schedule,
    activeProjects,
    focusCapture,
    toggleItem,
    openDetail,
    openProject,
  } = useWorkspace();

  if (firstUse)
    return (
      <EmptyDashboard
        items={items}
        completedIds={completedIds}
        referenceDate={workspaceDate}
        onAddTask={focusCapture}
        onToggle={toggleItem}
        onDetail={openDetail}
      />
    );

  return (
    <>
      <WorkMetrics
        items={items}
        completedIds={completedIds}
        schedule={schedule}
        referenceDate={workspaceDate}
      />
      <div className="dashboard-zones">
        <div className="work-zone">
          <AttentionPanel
            items={items}
            completedIds={completedIds}
            onToggle={toggleItem}
            onDetail={openDetail}
          />
          <WorkInsights items={items} completedIds={completedIds} />
        </div>
        <TimelinePanel items={schedule} onDetail={openDetail} />
      </div>
      <ActiveProjects
        projects={activeProjects}
        items={items}
        completedIds={completedIds}
        onProject={openProject}
      />
    </>
  );
}
