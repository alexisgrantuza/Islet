import { describe, expect, it } from 'vitest';
import { taskDraft, taskPatch } from '../src/components/tabs/task-edit';

const task = {
  title: 'Book the venue',
  details: 'Owner: Dana\nBring the list',
  due: '2026-10-07T00:00',
  effort: 'M',
  priority: 'normal',
} as const;

describe('task editing', () => {
  it('preserves local midnight and sends only edited fields', () => {
    const draft = taskDraft(task);
    expect(draft).toMatchObject({ date: '2026-10-07', time: '00:00' });
    expect(taskPatch(task, draft)).toEqual({});
    expect(taskPatch(task, { ...draft, title: '  Confirm venue  ', effort: 'S', priority: 'high' }))
      .toEqual({ title: 'Confirm venue', effort: 'S', priority: 'high' });
  });

  it('supports day-only deadlines and clearing details and dates', () => {
    const draft = taskDraft(task);
    expect(taskPatch(task, { ...draft, time: '' })).toEqual({ due: '2026-10-07' });
    expect(taskPatch(task, { ...draft, date: '', details: '  ' })).toEqual({ due: null, details: null });
  });

  it('adds a local time without converting across timezones or changing the title', () => {
    const noDue = { ...task, due: undefined, details: undefined };
    const draft = taskDraft(noDue);
    expect(draft).toMatchObject({ date: '', time: '', details: '' });
    expect(taskPatch(noDue, { ...draft, date: '2028-02-29', time: '23:59' })).toEqual({ due: '2028-02-29T23:59' });
  });
});
