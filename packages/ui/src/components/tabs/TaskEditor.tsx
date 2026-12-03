import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { XP_BY_EFFORT } from '@islet/core';
import type { Effort, Priority, Task } from '@islet/core';
import { taskDraft, taskPatch } from './task-edit';
import type { TaskDraft } from './task-edit';
import type { TabProps } from './types';
import './task-editor.css';

export const EFFORT_LABEL = { S: 'Quick', M: 'Medium', L: 'Big' } as const;

interface TaskFieldsProps {
  draft: TaskDraft;
  onChange: (next: TaskDraft) => void;
  labelPrefix?: string;
  disabled?: boolean;
  hideTitle?: boolean;
}

export function TaskFields({ draft, onChange, labelPrefix, disabled, hideTitle }: TaskFieldsProps) {
  const label = (name: string, fallback: string) => labelPrefix ? `${labelPrefix} ${name}` : fallback;
  return (
    <fieldset class="task-fields" disabled={disabled}>
      {!hideTitle && (
        <label class="task-field-wide">
          Task title
          <input type="text" aria-label={label('title', 'Task title')} required maxLength={200}
            value={draft.title} onInput={(e) => onChange({ ...draft, title: e.currentTarget.value })} />
        </label>
      )}
      <label class="task-field-wide">
        Details
        <textarea aria-label={label('details', 'Details')} rows={2} maxLength={2000} placeholder="Optional"
          value={draft.details} onInput={(e) => onChange({ ...draft, details: e.currentTarget.value })} />
      </label>
      <label>
        Due date
        <input type="date" aria-label={label('date', 'Due date')} max="9999-12-31" value={draft.date}
          onInput={(e) => onChange({ ...draft, date: e.currentTarget.value, time: e.currentTarget.value ? draft.time : '' })} />
      </label>
      <label>
        Due time
        <input type="time" aria-label={label('time', 'Due time')} disabled={!draft.date} value={draft.time}
          onInput={(e) => onChange({ ...draft, time: e.currentTarget.value })} />
      </label>
      <label>
        Effort
        <select aria-label={label('effort', 'Effort')} value={draft.effort}
          onChange={(e) => onChange({ ...draft, effort: e.currentTarget.value as Effort })}>
          {(['S', 'M', 'L'] as const).map((effort) => (
            <option key={effort} value={effort}>{EFFORT_LABEL[effort]} · {XP_BY_EFFORT[effort]} XP</option>
          ))}
        </select>
      </label>
      <label>
        Priority
        <select aria-label={label('priority', 'Priority')} value={draft.priority}
          onChange={(e) => onChange({ ...draft, priority: e.currentTarget.value as Priority })}>
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High</option>
        </select>
      </label>
    </fieldset>
  );
}

interface TaskEditorProps extends Pick<TabProps, 'client' | 'report'> {
  task: Task;
  onClose: () => void;
}

export function TaskEditor({ task, client, report, onClose }: TaskEditorProps) {
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(() => taskDraft(task));
  const [saving, setSaving] = useState(false);
  useLayoutEffect(() => {
    form.current?.querySelector('input')?.focus();
  }, []);

  async function save(event: Event) {
    event.preventDefault();
    if (saving || !draft.title.trim()) return;
    const patch = taskPatch(task, draft);
    setSaving(true);
    try {
      if (Object.keys(patch).length) await client.updateTask(task.id, patch);
      onClose();
    } catch (error) {
      report(error);
      setSaving(false);
    }
  }

  return (
    <form class="tab task-editor" ref={form} aria-label="Edit task" onSubmit={save}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        if (!saving && !e.isComposing) onClose();
      }}>
      <h3 class="section-title">Edit task</h3>
      <TaskFields draft={draft} onChange={setDraft} disabled={saving} />
      <div class="task-editor-actions">
        <button type="button" class="btn btn-ghost" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" class="btn btn-primary" disabled={saving || !draft.title.trim()}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
