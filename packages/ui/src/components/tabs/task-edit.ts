import type { Effort, Priority, Task, TaskPatch } from '@islet/core';

type EditableTask = Pick<Task, 'title' | 'details' | 'due' | 'effort' | 'priority'>;

export interface TaskDraft {
  title: string;
  details: string;
  date: string;
  time: string;
  effort: Effort;
  priority: Priority;
}

export function taskDraft(task: EditableTask): TaskDraft {
  return {
    title: task.title,
    details: task.details ?? '',
    date: task.due?.slice(0, 10) ?? '',
    time: task.due?.slice(11) ?? '',
    effort: task.effort,
    priority: task.priority,
  };
}

export function taskPatch(task: EditableTask, draft: TaskDraft): TaskPatch {
  // Keep dates in the task's local wall time. Omit unchanged fields so a live
  // update from another window doesn't get overwritten when the editor saves.
  const due = draft.date ? draft.date + (draft.time ? `T${draft.time}` : '') : null;
  const details = draft.details.trim() || null;
  const patch: TaskPatch = {};
  if (draft.title.trim() !== task.title) patch.title = draft.title.trim();
  if (details !== (task.details ?? null)) patch.details = details;
  if (due !== (task.due ?? null)) patch.due = due;
  if (draft.effort !== task.effort) patch.effort = draft.effort;
  if (draft.priority !== task.priority) patch.priority = draft.priority;
  return patch;
}
