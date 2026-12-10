"use client";


import { useWorkspace } from "../providers/WorkspaceProvider";
import { ActiveProjects } from "./ActiveProjects";
import { AttentionPanel } from "./AttentionPanel";
import { EmptyDashboard } from "./EmptyDashboard";
import { TimelinePanel } from "./TimelinePanel";
import { WorkInsights, WorkMetrics } from "./WorkMetrics";

export function Overview() {
  const {
    firstUse, referenceDate, overview, sessionCaptured, sessionResolved,
    attention,
    completedIds,
    tasks,
    events,
    conflictIds,
    sessionUserId,
    workspacePeople,
    activeProjects,
    openTaskForm,
    openTask,
    toggleItem,
    openDetail,
    openProject,
  } = useWorkspace();

  if (firstUse)
    return (
      <EmptyDashboard
        items={attention}
        tasks={tasks}
        completedIds={completedIds}
        referenceDate={referenceDate}
        events={events}
        conflicts={conflictIds}
        me={sessionUserId}
        onAddTask={() => openTaskForm()}
        onToggle={toggleItem}
        onOpenTask={openTask}
        onDetail={openDetail}
      />
    );

  return (
    <>
      <WorkMetrics
        tasks={tasks}
        schedule={events}
        referenceDate={referenceDate}
        projection={overview?.metrics}
        sessionCaptured={sessionCaptured}
        sessionResolved={sessionResolved}
      />
      <div className="dashboard-zones">
        <div className="work-zone">
          <AttentionPanel
            items={attention}
            completedIds={completedIds}
            onToggle={toggleItem}
            onDetail={openDetail}
          />
          <WorkInsights tasks={tasks} people={workspacePeople} projection={overview?.metrics} />
        </div>
        <TimelinePanel
          items={events}
          conflicts={conflictIds}
          tasks={tasks}
          me={sessionUserId}
          onDetail={openDetail}
          onOpenTask={openTask}
        />
      </div>
      <ActiveProjects
        projects={activeProjects}
        tasks={tasks}
        onProject={openProject}
      />
    </>
  );
}
