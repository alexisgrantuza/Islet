import { describe, expect, it } from 'vitest';
import type { IslandNotification, Snapshot, Task } from '@islet/core';
import { createInitialState } from '@islet/core';
import { dueTone, groupTasks, hostOf, relativeTime } from '../src/format';
import { NotificationQueue, isStale } from '../src/notify-queue';

const note = (id: string, priority: IslandNotification['priority'], extra: Partial<IslandNotification> = {}): IslandNotification => ({
  id,
  kind: 'info',
  mood: 'chatty',
  text: id,
  priority,
  actions: [],
  ttlMs: 1000,
  createdAt: '2026-10-04T10:00:00Z',
  ...extra,
});

describe('NotificationQueue', () => {
  const never = () => false;

  it('keeps urgent notices when a focus session clears routine messages', () => {
    const q = new NotificationQueue();
    q.push(note('routine', 2));
    q.push(note('urgent', 3));
    q.clearRoutine();
    expect(q.next(never)?.id).toBe('urgent');
    expect(q.size).toBe(0);
  });

  it('serves higher priority first and keeps arrival order within a priority', () => {
    const q = new NotificationQueue();
    q.push(note('info-1', 0));
    q.push(note('cheer-1', 1));
    q.push(note('alert-1', 2));
    q.push(note('cheer-2', 1));
    q.push(note('info-2', 0));
    const order: string[] = [];
    for (let n = q.next(never); n; n = q.next(never)) order.push(n.id);
    expect(order).toEqual(['alert-1', 'cheer-1', 'cheer-2', 'info-1', 'info-2']);
  });

  it('replaces a queued notification that shares a dedupe key', () => {
    const q = new NotificationQueue();
    q.push(note('a', 1, { dedupeKey: 'k', text: 'old' }));
    q.push(note('b', 1, { dedupeKey: 'k', text: 'new' }));
    expect(q.size).toBe(1);
    expect(q.next(never)?.text).toBe('new');
  });

  it('skips outdated entries and bounds its size by dropping the least important', () => {
    const q = new NotificationQueue();
    for (let i = 0; i < 30; i++) q.push(note(`n${i}`, i === 29 ? 2 : 0));
    expect(q.size).toBe(20);
    expect(q.next(never)?.id).toBe('n29');
    expect(q.next((n) => n.id !== 'n5')?.id).toBe('n5');
  });
});

describe('isStale', () => {
  const snapshot = (): Snapshot => {
    const state = createInitialState('UTC');
    const task = (id: string, status: Task['status']): Task => ({
      id, title: id, status, effort: 'M', priority: 'normal', createdAt: '2026-10-04T10:00:00Z', origin: 'manual', links: [],
    });
    state.tasks = [task('open-task', 'open'), task('done-task', 'done')];
    state.proposals = [
      { id: 'p1', taskId: 'open-task', confidence: 0.6, rationale: '', createdAt: '', status: 'pending', event: { id: 'e', source: 'demo', kind: 'pr_merged', title: 't', at: '' } },
      { id: 'p2', taskId: 'open-task', confidence: 0.6, rationale: '', createdAt: '', status: 'accepted', event: { id: 'e2', source: 'demo', kind: 'pr_merged', title: 't', at: '' } },
    ];
    return { rev: 1, state, runtime: { agentBusy: false, agentMode: 'offline', heldCount: 0 }, derived: {} as Snapshot['derived'] };
  };

  it('drops prompts about suggestions or deadlines that were resolved in the meantime', () => {
    const s = snapshot();
    expect(isStale(note('a', 2, { kind: 'completion-proposal', ref: { proposalId: 'p1' } }), s)).toBe(false);
    expect(isStale(note('b', 2, { kind: 'completion-proposal', ref: { proposalId: 'p2' } }), s)).toBe(true);
    expect(isStale(note('c', 2, { kind: 'deadline', ref: { taskId: 'open-task' } }), s)).toBe(false);
    expect(isStale(note('d', 2, { kind: 'deadline', ref: { taskId: 'done-task' } }), s)).toBe(true);
    expect(isStale(note('e', 1, { kind: 'task-completed', ref: { taskId: 'done-task' } }), s)).toBe(false);
    expect(isStale(note('f', 1), null)).toBe(false);
  });
});

describe('groupTasks', () => {
  const NOW = new Date('2026-10-07T12:00:00Z');
  const task = (id: string, extra: Partial<Task> = {}): Task => ({
    id, title: id, status: 'open', effort: 'M', priority: 'normal', createdAt: `2026-10-0${id.length}T00:00:00Z`, origin: 'manual', links: [], ...extra,
  });

  it('splits open tasks by urgency and orders each group', () => {
    const groups = groupTasks(
      [
        task('later-b', { due: '2026-10-12' }),
        task('later-a', { due: '2026-10-09' }),
        task('today-pm', { due: '2026-10-07T17:00' }),
        task('today-am', { due: '2026-10-07T13:00' }),
        task('late', { due: '2026-10-06' }),
        task('late-timed', { due: '2026-10-07T09:00' }),
        task('anytime'),
        task('high', { priority: 'high' }),
      ],
      NOW,
      'UTC',
    );
    expect(groups.overdue.map((t) => t.id)).toEqual(['late', 'late-timed']);
    expect(groups.today.map((t) => t.id)).toEqual(['today-am', 'today-pm']);
    expect(groups.upcoming.map((t) => t.id)).toEqual(['later-a', 'later-b']);
    expect(groups.anytime.map((t) => t.id)).toEqual(['high', 'anytime']);
  });

  it('lists the most recent completions and ignores dismissed tasks', () => {
    const done = (id: string, at: string) => task(id, { status: 'done', completion: { at, by: 'user', xp: 1, streakBefore: { current: 0, best: 0, lastDay: null } } });
    const groups = groupTasks([done('a', '2026-10-07T09:00:00Z'), done('b', '2026-10-07T11:00:00Z'), task('gone', { status: 'dismissed' })], NOW, 'UTC', 1);
    expect(groups.done.map((t) => t.id)).toEqual(['b']);
    expect(Object.values(groups).flat().some((t) => t.id === 'gone')).toBe(false);
  });

  it('classifies a date-only due as late only after that day ends', () => {
    expect(dueTone('2026-10-07', NOW, 'UTC')).toBe('today');
    expect(dueTone('2026-10-06', NOW, 'UTC')).toBe('overdue');
    expect(dueTone('2026-10-08', NOW, 'UTC')).toBe('later');
  });
});

describe('labels', () => {
  const now = Date.parse('2026-10-07T12:00:00Z');
  it('writes relative times', () => {
    expect(relativeTime('2026-10-07T11:59:40Z', now)).toBe('just now');
    expect(relativeTime('2026-10-07T11:55:00Z', now)).toBe('5m ago');
    expect(relativeTime('2026-10-07T09:00:00Z', now)).toBe('3h ago');
    expect(relativeTime('2026-10-05T12:00:00Z', now)).toBe('2d ago');
  });

  it('shortens links to something recognisable', () => {
    expect(hostOf('https://github.com/acme/web/pull/142')).toBe('acme/web#142');
    expect(hostOf('https://www.example.com/a/b')).toBe('example.com');
    expect(hostOf('not a url')).toBe('not a url');
  });
});
