"use client";

import { useWorkspace } from "../providers/WorkspaceProvider";
import { TasksView } from "./TasksView";

export function WorkspaceTasks() {
  const {
    tasks,
    sessionUserId,
    activeProjects,
    workspacePeople,
    toggleItem,
    openTask,
    openTaskForm,
  } = useWorkspace();

  return (
    <TasksView
      tasks={tasks}
      me={sessionUserId}
      projects={activeProjects}
      people={workspacePeople}
      onToggle={toggleItem}
      onOpen={openTask}
      onEdit={(task) => openTaskForm(task)}
      onAddTask={() => openTaskForm()}
    />
  );
}
