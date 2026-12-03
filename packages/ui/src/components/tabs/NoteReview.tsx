import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { NotePreview } from '@islet/core';
import { EFFORT_LABEL, TaskFields } from './TaskEditor';
import { reviewRows, reviewSelection } from './note-review';
import type { TabProps } from './types';
import './note-review.css';

interface NoteReviewProps extends TabProps {
  preview: NotePreview;
  onClose: (saved: boolean) => void;
}

export function NoteReview({ preview, snapshot, client, report, onClose }: NoteReviewProps) {
  const form = useRef<HTMLFormElement>(null);
  const [rows, setRows] = useState(() => reviewRows(preview.tasks));
  const [saving, setSaving] = useState(false);
  const openTitles = snapshot.state.tasks.filter((task) => task.status === 'open').map((task) => task.title);
  const { tasks, duplicates, invalid } = reviewSelection(preview.tasks, rows, openTitles);
  const count = tasks.length - duplicates.size;
  const skipped = preview.duplicates + duplicates.size;
  const allSelected = rows.every((row) => row.included);
  const update = (index: number, patch: Partial<(typeof rows)[number]>) => {
    setRows((list) => list.map((row, i) => i === index ? { ...row, ...patch } : row));
  };
  useLayoutEffect(() => {
    const body = form.current?.closest('.tab-body');
    if (body) body.scrollTop = 0;
  }, []);

  async function confirm(event: Event) {
    event.preventDefault();
    if (saving || invalid) return;
    setSaving(true);
    try {
      await client.confirmNote(preview.id, tasks);
      onClose(true);
    } catch (error) {
      report(error);
      setSaving(false);
    }
  }

  const cancel = () => {
    if (saving) return;
    onClose(false);
    void client.cancelNote(preview.id).catch(report);
  };

  return (
    <form ref={form} class="tab note-review" aria-label="Review tasks" onSubmit={confirm}>
      <header>
        <div class="review-line">
          <h3 class="section-title">Review tasks</h3>
          {rows.length > 1 && (
            <button class="chip-btn" type="button" disabled={saving}
              onClick={() => setRows(rows.map((row) => ({ ...row, included: !allSelected })))}>
              {allSelected ? 'Deselect all' : 'Select all'}
            </button>
          )}
        </div>
        <strong class="review-name">{preview.title}</strong>
        <p class="review-hint">
          {rows.length ? 'Choose what to add. Open a task’s details to make changes.'
            : skipped ? 'These tasks are already on your list. Save just the note or cancel.'
            : 'No tasks found. Try a checklist with one action per line, or save just the note.'}
        </p>
        {skipped > 0 && <p class="review-hint" role="status">{skipped} duplicate{skipped === 1 ? '' : 's'} will be skipped.</p>}
      </header>
      {rows.map(({ included, draft, links }, index) => {
        const prefix = `Task ${index + 1}`;
        const disabled = !included || saving;
        const owner = draft.details.split('\n').find((line) => line.startsWith('Owner:'));
        const meta = [draft.date && [draft.date, draft.time].filter(Boolean).join(' '), EFFORT_LABEL[draft.effort],
          draft.priority !== 'normal' && `${draft.priority} priority`, owner, links.trim() && 'Links'].filter(Boolean);
        return (
          <div class="review-task" key={index} data-included={included}>
            <div class="review-line">
              <input type="checkbox" aria-label={`Include task ${index + 1}`} checked={included} disabled={saving}
                onChange={(event) => update(index, { included: event.currentTarget.checked })} />
              <input type="text" aria-label={`${prefix} title`} value={draft.title} required maxLength={200} disabled={disabled}
                onInput={(event) => update(index, { draft: { ...draft, title: event.currentTarget.value } })} />
            </div>
            {duplicates.has(index) && <p class="review-warning">Duplicate title. Rename this task to add it.</p>}
            {included && !draft.title.trim() && <p class="review-warning">Enter a title or uncheck this task.</p>}
            <details>
              <summary aria-label={`${prefix} options`}>Details <span>{meta.join(' · ')}</span></summary>
              <TaskFields hideTitle draft={draft} labelPrefix={prefix} disabled={disabled} onChange={(next) => update(index, { draft: next })} />
              <label class="review-links">
                Links, one per line
                <textarea aria-label={`${prefix} links`} rows={2} value={links} disabled={disabled}
                  onInput={(event) => update(index, { links: event.currentTarget.value })} />
              </label>
            </details>
          </div>
        );
      })}
      <footer class="review-line">
        <button class="btn btn-ghost" type="button" disabled={saving} onClick={cancel}>Cancel</button>
        <button class="btn btn-primary" type="submit" disabled={saving || invalid}>
          {saving ? 'Saving…' : count ? `Add ${count} task${count === 1 ? '' : 's'}` : 'Save note only'}
        </button>
      </footer>
    </form>
  );
}
