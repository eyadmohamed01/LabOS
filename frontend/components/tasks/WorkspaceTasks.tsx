"use client";

import { useWorkspace } from "../providers/WorkspaceProvider";
import { TasksView } from "./TasksView";

export function WorkspaceTasks() {
  const {
    tasks,
    items,
    activeProjects,
    workspacePeople,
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
      onToggle={toggleItem}
      onDetail={openDetail}
      onAddTask={focusCapture}
    />
  );
}
