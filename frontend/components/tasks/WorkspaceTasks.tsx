"use client";

import { useWorkspace } from "../providers/WorkspaceProvider";
import { TasksView } from "./TasksView";

export function WorkspaceTasks() {
  const {
    tasks,
    items,
    activeProjects,
    workspacePeople,
    schedule,
    toggleItem,
    openDetail,
    focusCapture,
  } = useWorkspace();

  return (
    <TasksView
      tasks={tasks}
      items={items}
      projects={activeProjects}
      people={workspacePeople}
      events={schedule}
      onToggle={toggleItem}
      onDetail={openDetail}
      onAddTask={focusCapture}
    />
  );
}
