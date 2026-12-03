import type { ExtractedTask, NoteSelection } from '@islet/core';
import { taskDraft, taskPatch } from './task-edit';

export function reviewRows(tasks: ExtractedTask[]) {
  return tasks.map((task) => ({ included: true, draft: taskDraft(task), links: task.links.join('\n') }));
}

export function reviewSelection(candidates: ExtractedTask[], rows: ReturnType<typeof reviewRows>, openTitles: string[]) {
  const tasks: NoteSelection[] = [];
  const duplicates = new Set<number>();
  let invalid = false;
  const seen = new Set(openTitles.map((title) => title.toLowerCase()));
  rows.forEach(({ included, draft, links }, index) => {
    if (!included) return;
    const key = draft.title.trim().replace(/\s+/g, ' ').toLowerCase();
    if (!key) invalid = true;
    else if (seen.has(key)) duplicates.add(index);
    else seen.add(key);
    const original = candidates[index]!;
    const selection: NoteSelection = { index, ...taskPatch(original, draft) };
    if (links !== original.links.join('\n')) {
      selection.links = links.split('\n').map((link) => link.trim()).filter(Boolean);
    }
    tasks.push(selection);
  });
  return { tasks, duplicates, invalid };
}
