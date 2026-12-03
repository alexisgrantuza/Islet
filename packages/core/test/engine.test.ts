import { describe, expect, it } from 'vitest';
import { HeuristicAgent } from '../src/agent/heuristic';
import type { Agent, CompletionMatch } from '../src/agent/types';
import { Engine, EngineError } from '../src/engine';
import { MemoryStorage, createInitialState } from '../src/storage';
import type { AppState, ExternalEvent, IslandNotification, Snapshot } from '../src/types';

const START = '2026-10-04T10:00:00Z'; // Sunday

function setup(options: { agent?: Agent; state?: AppState; start?: string } = {}) {
  const clock = { now: new Date(options.start ?? START) };
  const storage = new MemoryStorage(options.state ?? null);
  const engine = new Engine({
    storage,
    agent: options.agent ?? new HeuristicAgent(),
    clock: () => clock.now,
    rng: () => 0.5,
    timezone: 'UTC',
  });
  const notifications: IslandNotification[] = [];
  const snapshots: Snapshot[] = [];
  engine.subscribe((e) => {
    if (e.type === 'notification') notifications.push(e.notification);
    else snapshots.push(e.snapshot);
  });
  return {
    engine,
    storage,
    notifications,
    snapshots,
    at(iso: string) {
      clock.now = new Date(iso);
    },
    last: () => notifications[notifications.length - 1]!,
  };
}

async function ready(options: Parameters<typeof setup>[0] = {}) {
  const ctx = setup(options);
  await ctx.engine.init();
  return ctx;
}

const prEvent = (over: Partial<ExternalEvent> = {}): ExternalEvent => ({
  id: 'github:acme/web#142:merged',
  source: 'github',
  kind: 'pr_merged',
  title: 'Fix login redirect loop on Safari',
  at: '2026-10-04T09:50:00Z',
  repo: 'acme/web',
  number: 142,
  url: 'https://github.com/acme/web/pull/142',
  ...over,
});

const stubAgent = (matches: CompletionMatch[]): Agent => ({
  name: 'claude',
  extractTasks: async () => ({ tasks: [], agent: 'claude' }),
  matchCompletions: async () => ({ matches, agent: 'claude' }),
});

const MEETING_NOTES = `## Action items
- Dana to send the signed contract by Friday
- [ ] Prepare the kickoff deck for Monday 9am
- Priya: set up the shared Slack channel
- Fix login redirect bug https://github.com/acme/web/pull/142 (urgent)
`;

describe('notes', () => {
  it('turns a note into tasks, shows the agent as busy meanwhile, and announces the result', async () => {
    const t = await ready();
    const { note, tasks } = await t.engine.addNote({ title: 'Kickoff', text: MEETING_NOTES });

    expect(tasks).toHaveLength(4);
    expect(note.taskIds).toEqual(tasks.map((x) => x.id));
    expect(t.snapshots.some((s) => s.runtime.agentBusy && s.runtime.agentLabel === 'Reading “Kickoff”')).toBe(true);
    expect(t.snapshots.at(-1)!.runtime.agentBusy).toBe(false);

    expect(t.last()).toMatchObject({ kind: 'tasks-extracted', mood: 'chatty' });
    expect(t.last().text).toContain('Found 4 tasks in “Kickoff”');
    expect(t.last().text).toContain('“Prepare the kickoff deck” is due tomorrow 9:00 AM');
  });

  it('keeps only a preview of the note, never the full text', async () => {
    const t = await ready();
    const long = `- [ ] Send the deck\n${'filler line\n'.repeat(500)}`;
    const { note } = await t.engine.addNote({ text: long });
    expect(note.preview.length).toBe(400);
    expect(note.chars).toBe(long.trim().length);
    expect(JSON.stringify(t.engine.snapshot())).not.toContain('filler line\nfiller line\nfiller line\nfiller line\nfiller line\nfiller line\nfiller line\nfiller line\nfiller line\nfiller line\nfiller line\nfiller line');
  });

  it('derives a title from the first line or the file name', async () => {
    const t = await ready();
    expect((await t.engine.addNote({ text: '# Weekly sync\n- [ ] Send the deck' })).note.title).toBe('Weekly sync');
    expect((await t.engine.addNote({ text: '- [ ] Send the deck', fileName: 'Q4 planning.md', source: 'file' })).note.title).toBe('Q4 planning');
  });

  it('rejects empty and oversized notes with a clear error', async () => {
    const t = await ready();
    await expect(t.engine.addNote({ text: '   ' })).rejects.toMatchObject({ code: 'empty-note' });
    await expect(t.engine.addNote({ text: 'x'.repeat(100_001) })).rejects.toBeInstanceOf(EngineError);
  });

  it('skips tasks that repeat an open one and says so', async () => {
    const t = await ready();
    t.engine.addTask({ title: 'Update the pricing page' });
    const { tasks } = await t.engine.addNote({ text: '- [ ] Update pricing page\n- [ ] Send the deck' });
    expect(tasks.map((x) => x.title)).toEqual(['Send the deck']);
    expect(t.last().text).toContain('Skipped 1 duplicate');
  });

  it('reports when a note has no tasks', async () => {
    const t = await ready();
    const { tasks } = await t.engine.addNote({ text: 'Lunch was great. The weather is nice.' });
    expect(tasks).toEqual([]);
    expect(t.last()).toMatchObject({ kind: 'tasks-extracted', priority: 0 });
  });

  it('recovers from an agent failure without leaving the island stuck on thinking', async () => {
    const failing: Agent = {
      name: 'claude',
      extractTasks: async () => {
        throw new Error('network down');
      },
      matchCompletions: async () => ({ matches: [], agent: 'claude' }),
    };
    const t = await ready({ agent: failing });
    await expect(t.engine.addNote({ text: '- [ ] Send the deck' })).rejects.toThrow('network down');
    expect(t.engine.snapshot().runtime.agentBusy).toBe(false);
    expect(t.last().mood).toBe('alert');
  });

  it('uses the plain voice in professional mode', async () => {
    const t = await ready();
    t.engine.setSettings({ professionalMode: true });
    await t.engine.addNote({ title: 'Kickoff', text: '- [ ] Send the deck' });
    expect(t.last().text).toBe('1 task extracted from “Kickoff”.');
  });
});

describe('reviewing a note', () => {
  it('keeps previews out of saved state and discards them on cancel', async () => {
    const t = await ready();
    const before = t.engine.snapshot().state;
    const preview = await t.engine.previewNote({ text: MEETING_NOTES + 'x'.repeat(500), source: 'file', fileName: 'Kickoff.md' });
    expect(preview).toMatchObject({ title: 'Kickoff', source: 'file', fileName: 'Kickoff.md', agent: 'offline' });
    expect(preview.preview).toHaveLength(400);
    expect(preview.tasks).toHaveLength(4);
    expect(t.engine.snapshot().runtime.agentBusy).toBe(false);
    t.engine.cancelNote(preview.id);
    expect(() => t.engine.confirmNote(preview.id, [{ index: 0 }])).toThrow(EngineError);
    await t.engine.flush();
    expect(t.storage.state).toBeNull();
    expect(t.engine.snapshot().state).toEqual(before);
    expect(t.notifications).toEqual([]);
  });

  it('commits only selected edits once, preserving links without asking the agent again', async () => {
    let reads = 0;
    const agent = new HeuristicAgent();
    const t = await ready({ agent: {
      ...stubAgent([]),
      extractTasks: async (input) => {
        reads++;
        return agent.extractTasks(input);
      },
    } });
    const preview = await t.engine.previewNote({ text: MEETING_NOTES });
    const selected = [{ index: 3, title: 'Check Safari', details: 'Owner: Raj', due: '2026-10-09T12:15', priority: 'low', effort: 'S' } as const];
    const { note, tasks } = t.engine.confirmNote(preview.id, selected);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      title: 'Check Safari', details: 'Owner: Raj', due: '2026-10-09T12:15', priority: 'low', effort: 'S',
      origin: 'note', noteId: note.id, links: ['https://github.com/acme/web/pull/142'],
    });
    expect(note.taskIds).toEqual([tasks[0]!.id]);
    expect(() => t.engine.confirmNote(preview.id, selected)).toThrow(EngineError);
    expect(reads).toBe(1);
    expect(t.engine.snapshot().state.notes).toHaveLength(1);
    expect(t.notifications).toHaveLength(1);
  });

  it('skips known duplicates, newly opened tasks and titles made identical in review', async () => {
    const t = await ready();
    t.engine.addTask({ title: 'Book the room' });
    const preview = await t.engine.previewNote({ text: '- [ ] Book the room\n- [ ] Check tickets\n- [ ] Send the deck\n- [ ] Order lunch' });
    expect(preview.duplicates).toBe(1);
    expect(preview.tasks.map((task) => task.title)).toEqual(['Check tickets', 'Send the deck', 'Order lunch']);
    t.engine.addTask({ title: 'Check tickets' });
    const { note, tasks } = t.engine.confirmNote(preview.id, [{ index: 0 }, { index: 1 }, { index: 2, title: ' SEND  the DECK ' }]);
    expect(tasks.map((task) => task.title)).toEqual(['Send the deck']);
    expect(note.duplicates).toBe(3);
  });

  it('rejects invalid edits atomically and leaves the preview available to correct', async () => {
    const t = await ready();
    const preview = await t.engine.previewNote({ text: MEETING_NOTES });
    for (const bad of [{ index: 0 }, { index: -1 }, { index: 1, title: ' ' }, { index: 1, due: 'not-a-date' }]) {
      expect(() => t.engine.confirmNote(preview.id, [{ index: 0 }, bad])).toThrow(EngineError);
    }
    expect(t.engine.snapshot().state.tasks).toEqual([]);
    expect(t.engine.snapshot().state.notes).toEqual([]);
    const { tasks } = t.engine.confirmNote(preview.id, [{ index: 0, due: null, details: null }]);
    expect(tasks[0]!.due).toBeUndefined();
    expect(tasks[0]!.details).toBeUndefined();
  });

  it('saves a note without tasks only on explicit confirmation', async () => {
    const t = await ready();
    const preview = await t.engine.previewNote({ text: 'Lunch was great.' });
    expect(preview.tasks).toEqual([]);
    expect(t.engine.snapshot().state.notes).toEqual([]);
    expect(t.engine.confirmNote(preview.id, []).note.taskIds).toEqual([]);
    expect(t.engine.snapshot().state.notes).toHaveLength(1);
  });

  it('acknowledges a note saved with every candidate deselected', async () => {
    const t = await ready();
    const preview = await t.engine.previewNote({ title: 'Kickoff', text: MEETING_NOTES });
    t.engine.confirmNote(preview.id, []);
    expect(t.last().text).toMatch(/saved/i);
    expect(t.engine.snapshot().state.tasks).toEqual([]);
  });
});

describe('repeated notes', () => {
  it('remembers how many tasks it left out because they were already on the list', async () => {
    const t = await ready();
    await t.engine.addNote({ title: 'Kickoff', text: '- [ ] Send the deck\n- [ ] Book the venue' });
    await t.engine.addNote({ title: 'Kickoff again', text: '- [ ] Send the deck\n- [ ] Book the venue\n- [ ] Order lunch' });
    const [second, first] = t.engine.snapshot().state.notes;
    expect(first!.taskIds).toHaveLength(2);
    expect(first!.duplicates).toBeUndefined();
    expect(second!.taskIds).toHaveLength(1);
    expect(second!.duplicates).toBe(2);
  });
});

describe('mascot motion setting', () => {
  it('defaults to random, accepts the known styles and rejects others', async () => {
    const t = await ready();
    expect(t.engine.snapshot().state.settings.motion).toBe('random');
    t.engine.setSettings({ motion: 'slash' });
    expect(t.engine.snapshot().state.settings.motion).toBe('slash');
    expect(() => t.engine.setSettings({ motion: 'explode' as never })).toThrow(/Motion must be one of/);
    expect(t.engine.snapshot().state.settings.motion).toBe('slash');
  });
});

describe('manual tasks', () => {
  it('reads dates and priority out of a quick-add line', async () => {
    const t = await ready();
    const task = t.engine.addTask({ title: 'Call Dana tomorrow at 3pm', parse: true });
    expect(task).toMatchObject({ title: 'Call Dana', due: '2026-10-05T15:00', origin: 'manual' });
  });

  it('validates edits', async () => {
    const t = await ready();
    const task = t.engine.addTask({ title: 'Send the deck' });
    expect(() => t.engine.updateTask(task.id, { due: 'next tuesday' })).toThrow(EngineError);
    expect(() => t.engine.updateTask(task.id, { title: '   ' })).toThrow(EngineError);
    expect(t.engine.updateTask(task.id, { due: '2026-10-09', priority: 'high' })).toMatchObject({ due: '2026-10-09', priority: 'high' });
    expect(t.engine.updateTask(task.id, { due: null }).due).toBeUndefined();
  });

  it('leaves the whole task unchanged when one field of an edit is invalid', async () => {
    const { engine } = await ready();
    const task = engine.addTask({ title: 'Send the deck', details: 'Draft', due: '2026-10-05' });
    const before = engine.snapshot();
    expect(() => engine.updateTask(task.id, { title: 'Edited', details: null, due: '2026-02-30' })).toThrow(EngineError);
    expect(engine.snapshot()).toEqual(before);
  });

  it('restores a dismissed note task with its edits, links and progress intact', async () => {
    const { engine } = await ready();
    engine.completeTask(engine.addTask({ title: 'Fix typo' }).id);
    const { tasks } = await engine.addNote({ text: '- [ ] Review https://github.com/acme/web/pull/142' });
    const id = tasks[0]!.id;
    engine.updateTask(id, { title: 'Check changes', details: 'Ask Dana', due: '2026-10-10T13:30', priority: 'high', effort: 'L' });
    const before = engine.snapshot().state;
    expect(before.tasks[1]!.links).toContain('https://github.com/acme/web/pull/142');
    engine.dismissTask(id);
    engine.restoreTask(id);
    expect(engine.snapshot().state).toMatchObject({ tasks: before.tasks, progress: before.progress });
    expect(engine.snapshot().state.activity[0]!.text).toContain('Restored');
  });

  it('keeps a stale restore from undoing a newer completion', async () => {
    const { engine } = await ready();
    const { id } = engine.addTask({ title: 'Check changes' });
    engine.completeTask(id);
    const before = engine.snapshot();
    expect(() => engine.restoreTask(id)).toThrow(EngineError);
    expect(() => engine.restoreTask('missing')).toThrow(EngineError);
    expect(engine.snapshot()).toEqual(before);
  });

  it('retires suggestions when a task is dismissed', async () => {
    const { engine } = await ready();
    const { id } = engine.addTask({ title: 'Fix login redirect bug' });
    await engine.ingestEvents([prEvent()]);
    engine.dismissTask(id);
    expect(engine.snapshot().state.proposals[0]!.status).toBe('expired');
  });

  it('refuses to act on missing or finished tasks', async () => {
    const t = await ready();
    expect(() => t.engine.completeTask('nope')).toThrow(EngineError);
    const task = t.engine.addTask({ title: 'Send the deck' });
    t.engine.completeTask(task.id);
    expect(() => t.engine.completeTask(task.id)).toThrow(/already finished/);
  });
});

describe('XP, levels and streaks', () => {
  it('awards XP with a streak bonus and celebrates', async () => {
    const t = await ready();
    const task = t.engine.addTask({ title: 'Write the brief', effort: 'M' });
    const result = t.engine.completeTask(task.id);

    expect(result.xp).toBe(26);
    const snap = t.engine.snapshot();
    expect(snap.state.progress).toMatchObject({ xp: 26, totalCompleted: 1, streak: { current: 1, best: 1, lastDay: '2026-10-04' } });
    expect(snap.derived).toMatchObject({ level: 1, streakDays: 1, stage: 1 });
    expect(t.last()).toMatchObject({ kind: 'task-completed', mood: 'celebrating', xp: 26, confetti: true });
    expect(t.last().xp).toBe(26);
  });

  it('extends the streak on consecutive days but not for a second task on the same day', async () => {
    const t = await ready();
    const a = t.engine.addTask({ title: 'Task alpha' });
    const b = t.engine.addTask({ title: 'Task bravo' });
    const c = t.engine.addTask({ title: 'Task charlie' });
    t.engine.completeTask(a.id);
    t.engine.completeTask(b.id);
    expect(t.engine.snapshot().state.progress.streak.current).toBe(1);

    t.at('2026-10-05T09:00:00Z');
    t.engine.completeTask(c.id);
    expect(t.engine.snapshot().state.progress.streak).toMatchObject({ current: 2, best: 2 });
    expect(t.engine.snapshot().derived.streakDays).toBe(2);
  });

  it('shows a lapsed streak as zero without erasing the record', async () => {
    const t = await ready();
    t.engine.completeTask(t.engine.addTask({ title: 'Task alpha' }).id);
    t.at('2026-10-08T09:00:00Z');
    const snap = t.engine.snapshot();
    expect(snap.derived.streakDays).toBe(0);
    expect(snap.state.progress.streak.best).toBe(1);
  });

  it('announces level-ups with the new level', async () => {
    const t = await ready();
    const a = t.engine.addTask({ title: 'Big job one', effort: 'L' });
    const b = t.engine.addTask({ title: 'Big job two', effort: 'L' });
    t.engine.completeTask(a.id);
    expect(t.last().text).not.toContain('Level 2');
    t.engine.completeTask(b.id);
    expect(t.last().text).toContain('Level 2!');
    expect(t.engine.snapshot().derived.level).toBe(2);
  });

  it('announces the cosmetic unlock when the mascot evolves', async () => {
    const state = createInitialState('UTC');
    state.progress.xp = 280;
    const t = await ready({ state });
    t.engine.completeTask(t.engine.addTask({ title: 'Big job', effort: 'L' }).id);
    expect(t.last().text).toContain('Level 3!');
    expect(t.last().text).toContain('a scarf');
    expect(t.engine.snapshot().derived.stage).toBe(2);
  });

  it('calls out streak milestones', async () => {
    const state = createInitialState('UTC');
    state.progress.streak = { current: 2, best: 2, lastDay: '2026-10-03' };
    const t = await ready({ state });
    t.engine.completeTask(t.engine.addTask({ title: 'Task alpha' }).id);
    expect(t.last().text).toContain('3-day streak');
  });

  it('keeps professional mode free of confetti', async () => {
    const t = await ready();
    t.engine.setSettings({ professionalMode: true });
    t.engine.completeTask(t.engine.addTask({ title: 'Task alpha' }).id);
    expect(t.last().confetti).toBe(false);
    expect(t.last().text).toMatch(/^Completed “Task alpha”\./);
  });
});

describe('undo', () => {
  it('gives XP back and restores the streak when undoing the latest completion', async () => {
    const t = await ready();
    const task = t.engine.addTask({ title: 'Task alpha' });
    t.engine.completeTask(task.id);
    t.engine.reopenTask(task.id);
    const { progress } = t.engine.snapshot().state;
    expect(progress).toMatchObject({ xp: 0, totalCompleted: 0, streak: { current: 0, best: 0, lastDay: null } });
    expect(t.engine.snapshot().state.tasks[0]).toMatchObject({ status: 'open' });
  });

  it('leaves the streak alone when an earlier completion is undone', async () => {
    const t = await ready();
    const a = t.engine.addTask({ title: 'Task alpha' });
    const b = t.engine.addTask({ title: 'Task bravo' });
    t.engine.completeTask(a.id);
    t.at('2026-10-04T10:05:00Z');
    t.engine.completeTask(b.id);
    t.engine.reopenTask(a.id);
    expect(t.engine.snapshot().state.progress).toMatchObject({ totalCompleted: 1, streak: { current: 1 } });
  });
});

describe('detecting completion from integrations', () => {
  it('ignores the same PR number in another repository, even with a bare number in the title', async () => {
    const t = await ready();
    t.engine.addTask({ title: 'Merge web PR #42', details: 'https://github.com/acme/web/pull/42' });
    await t.engine.ingestEvents([prEvent({
      id: 'github:acme/mobile#42:merged', repo: 'acme/mobile', number: 42, url: 'https://github.com/acme/mobile/pull/42',
    })]);
    expect(t.notifications).toHaveLength(0);
    expect(t.engine.snapshot().state.tasks[0]!.status).toBe('open');
    expect(t.engine.snapshot().state.proposals).toHaveLength(0);
  });

  it('automatically completes a unique issue link in details', async () => {
    const t = await ready();
    t.engine.addTask({ title: 'Close the ticket', details: 'https://github.com/ACME/Web/issues/142?ref=list' });
    await t.engine.ingestEvents([prEvent({ kind: 'issue_closed', url: 'https://github.com/acme/web/issues/142' })]);
    expect(t.last().kind).toBe('task-completed');
    t.engine.act(t.last().id, 'undo');
    expect(t.engine.snapshot().state.tasks[0]!.status).toBe('open');
  });

  it.each([
    'https://notgithub.com/acme/web/pull/142',
    'https://example.com/acme/web#142',
  ])('does not turn an unrelated URL into a GitHub link during quick-add: %s', async (url) => {
    const t = await ready();
    t.engine.addTask({ title: `Merge ${url}`, parse: true });
    await t.engine.ingestEvents([prEvent()]);
    expect(t.engine.snapshot().state.tasks[0]!.status).toBe('open');
  });

  it.each([
    ['bare number', 'Merge #142'],
    ['identical title', prEvent().title],
    ['multiple references', 'Merge acme/web#142 and acme/web#143'],
  ])('requires confirmation for %s even at a low auto-completion threshold', async (_, title) => {
    const t = await ready();
    t.engine.setSettings({ askAt: 0.5, autoCompleteAt: 0.5 });
    t.engine.addTask({ title });
    await t.engine.ingestEvents([prEvent()]);
    expect(t.last().kind).toBe('completion-proposal');
    expect(t.engine.snapshot().state.progress.xp).toBe(0);
  });

  it('checks model matches against all open tasks, including candidates omitted by the model', async () => {
    const matches: CompletionMatch[] = [];
    const t = await ready({ agent: stubAgent(matches) });
    const wrong = t.engine.addTask({ title: 'Ship acme/mobile#142' });
    const first = t.engine.addTask({ title: 'Review acme/web#142' });
    t.engine.addTask({ title: 'Merge it', details: prEvent().url });
    matches.push(
      { taskId: wrong.id, eventId: prEvent().id, confidence: 1, rationale: 'same number' },
      { taskId: first.id, eventId: prEvent().id, confidence: 0.99, rationale: 'linked' },
    );
    await t.engine.ingestEvents([prEvent()]);
    expect(t.engine.snapshot().state.proposals).toMatchObject([{ taskId: first.id, status: 'pending' }]);
    expect(t.engine.snapshot().state.tasks.every((task) => task.status === 'open')).toBe(true);
  });

  it('requires confirmation for a model match on a recurring meeting URL or title alone', async () => {
    const matches: CompletionMatch[] = [];
    const t = await ready({ agent: stubAgent(matches) });
    const url = 'https://meet.google.com/abc-defg-hij';
    const call = t.engine.addTask({ title: 'Call with Dana', details: url });
    const fix = t.engine.addTask({ title: prEvent().title });
    const meeting: ExternalEvent = { id: 'gcal:1', kind: 'meeting_ended', source: 'gcal', title: call.title, url, at: START };
    matches.push(
      { taskId: call.id, eventId: meeting.id, confidence: 1, rationale: 'same meeting' },
      { taskId: fix.id, eventId: prEvent().id, confidence: 1, rationale: 'same title' },
    );
    await t.engine.ingestEvents([meeting, prEvent()]);
    expect(t.engine.snapshot().state.proposals).toHaveLength(2);
    expect(t.engine.snapshot().state.progress.totalCompleted).toBe(0);
  });

  it('completes a task automatically when the PR it links to is merged, with an undo', async () => {
    const t = await ready();
    const task = t.engine.addTask({ title: 'Ship the login fix https://github.com/acme/web/pull/142', parse: true });
    expect(task.links).toEqual(['https://github.com/acme/web/pull/142']);

    await t.engine.ingestEvents([prEvent()]);

    expect(t.engine.snapshot().state.tasks[0]).toMatchObject({ status: 'done', completion: { by: 'integration', eventId: prEvent().id } });
    const n = t.last();
    expect(n.text).toContain('PR #142 merged. I marked “Ship the login fix acme/web#142” done.');
    expect(n.actions.map((a) => a.id)).toEqual(['undo']);
    expect(t.engine.snapshot().state.activity.find((a) => a.text.startsWith('Completed'))?.detail).toContain('98% sure');

    t.engine.act(n.id, 'undo');
    expect(t.engine.snapshot().state.tasks[0]!.status).toBe('open');
    expect(t.engine.snapshot().state.progress.xp).toBe(0);
  });

  it('asks before completing when the match is only a likely one', async () => {
    const t = await ready();
    const task = t.engine.addTask({ title: 'Fix login redirect bug' });
    await t.engine.ingestEvents([prEvent()]);

    const ask = t.last();
    expect(ask).toMatchObject({ kind: 'completion-proposal', mood: 'chatty' });
    expect(ask.text).toBe('PR #142 merged. Is “Fix login redirect bug” done?');
    expect(ask.actions.map((a) => a.id)).toEqual(['accept', 'reject']);
    expect(t.engine.snapshot().state.tasks.find((x) => x.id === task.id)!.status).toBe('open');

    t.engine.act(ask.id, 'accept');
    expect(t.engine.snapshot().state.tasks.find((x) => x.id === task.id)!.status).toBe('done');
    expect(t.engine.snapshot().state.proposals[0]!.status).toBe('accepted');
  });

  it('publishes the new suggestion before the notification that refers to it', async () => {
    const t = await ready();
    t.engine.addTask({ title: 'Fix login redirect bug' });
    const seen: string[] = [];
    t.engine.subscribe((e) => {
      if (e.type === 'snapshot') seen.push(...e.snapshot.state.proposals.filter((p) => p.status === 'pending').map((p) => p.id));
      else if (e.notification.kind === 'completion-proposal') {
        expect(seen).toContain(e.notification.ref!.proposalId);
        seen.push('checked');
      }
    });
    await t.engine.ingestEvents([prEvent()]);
    expect(seen).toContain('checked');
  });

  it('keeps the task open when the user says not yet', async () => {
    const t = await ready();
    const task = t.engine.addTask({ title: 'Fix login redirect bug' });
    await t.engine.ingestEvents([prEvent()]);
    t.engine.act(t.last().id, 'reject');
    expect(t.engine.snapshot().state.tasks.find((x) => x.id === task.id)!.status).toBe('open');
    expect(t.engine.snapshot().state.proposals[0]!.status).toBe('rejected');
  });

  it('never processes the same event twice', async () => {
    const t = await ready();
    t.engine.addTask({ title: 'Fix login redirect bug' });
    await t.engine.ingestEvents([prEvent()]);
    const count = t.notifications.length;
    await t.engine.ingestEvents([prEvent()]);
    expect(t.notifications).toHaveLength(count);
  });

  it('ignores events when nothing is open, but still remembers them', async () => {
    const t = await ready();
    await t.engine.ingestEvents([prEvent()]);
    expect(t.notifications).toHaveLength(0);
    expect(t.engine.snapshot().state.processedEventIds).toContain(prEvent().id);
  });

  it('ignores unrelated events', async () => {
    const t = await ready();
    t.engine.addTask({ title: 'Buy milk' });
    await t.engine.ingestEvents([prEvent()]);
    expect(t.notifications).toHaveLength(0);
  });

  it('summarises a burst instead of flooding the island', async () => {
    const t = await ready();
    const events: ExternalEvent[] = [];
    for (let i = 1; i <= 4; i++) {
      t.engine.addTask({ title: `Ship change https://github.com/acme/web/pull/${i}`, parse: true });
      events.push(prEvent({ id: `github:acme/web#${i}:merged`, number: i, url: `https://github.com/acme/web/pull/${i}`, title: `Change ${i}` }));
    }
    await t.engine.ingestEvents(events);
    const completions = t.notifications.filter((n) => n.kind === 'task-completed');
    expect(completions).toHaveLength(3);
    expect(completions[2]!.text).toBe('GitHub was busy: 4 tasks done.');
    expect(completions[2]!.xp).toBeGreaterThan(0);
    expect(t.engine.snapshot().state.tasks.every((x) => x.status === 'done')).toBe(true);
  });

  it('ignores matches that point at unknown tasks or events', async () => {
    const t = await ready({
      agent: stubAgent([
        { taskId: 'ghost', eventId: prEvent().id, confidence: 0.99, rationale: 'made up' },
        { taskId: 'also-ghost', eventId: 'ghost-event', confidence: 0.99, rationale: 'made up' },
      ]),
    });
    t.engine.addTask({ title: 'Buy milk' });
    await t.engine.ingestEvents([prEvent()]);
    expect(t.notifications).toHaveLength(0);
    expect(t.engine.snapshot().state.tasks[0]!.status).toBe('open');
  });

  it('clamps out-of-range confidence from a model instead of trusting it', async () => {
    const agent: Agent = {
      name: 'claude',
      extractTasks: async () => ({ tasks: [], agent: 'claude' }),
      matchCompletions: async ({ events, openTasks }) => ({
        agent: 'claude',
        matches: [
          { taskId: openTasks[0]!.id, eventId: events[0]!.id, confidence: 7, rationale: 'certain' },
          { taskId: openTasks[1]!.id, eventId: events[1]!.id, confidence: -3, rationale: 'negative' },
        ],
      }),
    };
    const t = await ready({ agent });
    t.engine.addTask({ title: 'Merge acme/web#142' });
    t.engine.addTask({ title: 'Call the bank' });
    await t.engine.ingestEvents([prEvent({ id: 'e1' }), prEvent({ id: 'e2', number: 2, url: 'https://github.com/acme/web/pull/2' })]);
    expect(t.engine.snapshot().state.tasks.map((x) => x.status)).toEqual(['done', 'open']);
    expect(t.engine.snapshot().state.activity.find((a) => a.text.startsWith('Completed'))?.detail).toContain('100% sure');
  });

  it('honours a stricter auto-complete threshold from settings', async () => {
    const t = await ready();
    t.engine.setSettings({ autoCompleteAt: 1, askAt: 0.5 });
    t.engine.addTask({ title: 'Ship the login fix https://github.com/acme/web/pull/142', parse: true });
    await t.engine.ingestEvents([prEvent()]);
    expect(t.last().kind).toBe('completion-proposal');
  });
});

describe('time-based alerts', () => {
  it('warns once as a timed deadline approaches, then once when it is missed', async () => {
    const t = await ready();
    t.engine.addTask({ title: 'Send the deck', due: '2026-10-04T11:00' });
    t.engine.addTask({ title: 'Plan the week', due: '2026-10-04' });

    t.engine.tick();
    expect(t.notifications.filter((n) => n.kind === 'deadline')).toHaveLength(1);
    expect(t.last()).toMatchObject({ kind: 'deadline', mood: 'alert' });
    expect(t.last().text).toBe('Heads up: “Send the deck” is due in 60 min.');
    t.engine.tick();
    expect(t.notifications.filter((n) => n.kind === 'deadline')).toHaveLength(1);

    t.at('2026-10-04T11:05:00Z');
    t.engine.tick();
    t.engine.tick();
    expect(t.notifications.filter((n) => n.kind === 'overdue')).toHaveLength(1);
    expect(t.notifications.some((n) => n.text.includes('Plan the week'))).toBe(false);
  });

  it('stays quiet about a task that was already late when it was created', async () => {
    const t = await ready();
    t.engine.addTask({ title: 'Send the deck', due: '2026-10-03T09:00' });
    t.engine.tick();
    expect(t.notifications).toHaveLength(0);
  });

  it('can complete straight from a deadline alert', async () => {
    const t = await ready();
    const task = t.engine.addTask({ title: 'Send the deck', due: '2026-10-04T10:30' });
    t.engine.tick();
    t.engine.act(t.last().id, 'complete');
    expect(t.engine.snapshot().state.tasks.find((x) => x.id === task.id)!.status).toBe('done');
  });

  it('nudges once per evening when a streak is about to end', async () => {
    const state = createInitialState('UTC');
    state.progress.streak = { current: 4, best: 4, lastDay: '2026-10-03' };
    const t = await ready({ state, start: '2026-10-04T17:00:00Z' });
    t.engine.addTask({ title: 'Task alpha' });

    t.engine.tick();
    expect(t.notifications).toHaveLength(0);

    t.at('2026-10-04T18:00:00Z');
    t.engine.tick();
    t.engine.tick();
    expect(t.notifications).toHaveLength(1);
    expect(t.last()).toMatchObject({ kind: 'streak-risk', mood: 'alert' });
    expect(t.last().text).toContain('4-day streak');
  });

  it('does not nudge once something was completed today, or when the reminder is off', async () => {
    const state = createInitialState('UTC');
    state.progress.streak = { current: 4, best: 4, lastDay: '2026-10-03' };
    const done = await ready({ state: structuredClone(state), start: '2026-10-04T19:00:00Z' });
    done.engine.completeTask(done.engine.addTask({ title: 'Task alpha' }).id);
    const before = done.notifications.length;
    done.engine.tick();
    expect(done.notifications).toHaveLength(before);

    const off = await ready({ state: structuredClone(state), start: '2026-10-04T19:00:00Z' });
    off.engine.setSettings({ streakReminderHour: -1 });
    off.engine.addTask({ title: 'Task alpha' });
    off.engine.tick();
    expect(off.notifications).toHaveLength(0);
  });

  it('expires suggestions nobody answered', async () => {
    const t = await ready();
    t.engine.addTask({ title: 'Fix login redirect bug' });
    await t.engine.ingestEvents([prEvent()]);
    t.at('2026-10-08T10:00:00Z');
    t.engine.tick();
    expect(t.engine.snapshot().state.proposals[0]!.status).toBe('expired');
  });
});

describe('focus mode', () => {
  it('holds notifications while focused and summarises them afterwards', async () => {
    const t = await ready();
    t.engine.setSettings({ focusMode: true });
    t.engine.completeTask(t.engine.addTask({ title: 'Task alpha' }).id);
    expect(t.notifications).toHaveLength(0);
    expect(t.engine.snapshot().runtime.heldCount).toBe(1);

    t.engine.setSettings({ focusMode: false });
    expect(t.last().kind).toBe('digest');
    expect(t.last().text).toBe('Welcome back! While you focused: 1 task completed, 1 update waiting.');
    expect(t.engine.snapshot().runtime.heldCount).toBe(0);
  });

  it('says nothing when nothing happened while focused', async () => {
    const t = await ready();
    t.engine.setSettings({ focusMode: true });
    t.engine.setSettings({ focusMode: false });
    expect(t.notifications).toHaveLength(0);
  });
});

describe('settings', () => {
  it('rejects values that would break behaviour', async () => {
    const t = await ready();
    expect(() => t.engine.setSettings({ timezone: 'Mars/Olympus' })).toThrow(EngineError);
    expect(() => t.engine.setSettings({ streakReminderHour: 25 })).toThrow(EngineError);
    expect(() => t.engine.setSettings({ askAt: 0.9, autoCompleteAt: 0.5 })).toThrow(EngineError);
    expect(t.engine.snapshot().state.settings.askAt).toBe(0.5);
  });
});

describe('persistence', () => {
  it('writes through to storage and restores in a new engine', async () => {
    const t = await ready();
    t.engine.completeTask(t.engine.addTask({ title: 'Task alpha' }).id);
    t.engine.addTask({ title: 'Task bravo' });
    await t.engine.flush();

    const again = new Engine({ storage: t.storage, agent: new HeuristicAgent(), clock: () => new Date(START), timezone: 'UTC' });
    await again.init();
    const snap = again.snapshot();
    expect(snap.state.tasks.map((x) => [x.title, x.status])).toEqual([['Task alpha', 'done'], ['Task bravo', 'open']]);
    expect(snap.state.progress.xp).toBe(26);
  });

  it('reports storage failures instead of swallowing them', async () => {
    const errors: unknown[] = [];
    const engine = new Engine({
      storage: { load: async () => null, save: async () => { throw new Error('disk full'); } },
      agent: new HeuristicAgent(),
      timezone: 'UTC',
      onError: (e) => errors.push(e),
    });
    await engine.init();
    engine.addTask({ title: 'Task alpha' });
    await engine.flush();
    expect(errors).toHaveLength(1);
  });

  it('keeps the finished-task history bounded', async () => {
    const t = await ready();
    for (let i = 0; i < 320; i++) t.engine.completeTask(t.engine.addTask({ title: `Task number ${i}`, effort: 'S' }).id);
    expect(t.engine.snapshot().state.tasks.length).toBeLessThanOrEqual(300);
    expect(t.engine.snapshot().state.progress.totalCompleted).toBe(320);
  });
});

describe('time passing', () => {
  it('announces a new day so the displayed streak does not go stale at midnight', async () => {
    const state = createInitialState('UTC');
    state.progress.streak = { current: 4, best: 4, lastDay: '2026-10-04' };
    const t = await ready({ state, start: '2026-10-04T23:50:00Z' });
    expect(t.engine.snapshot().derived).toMatchObject({ today: '2026-10-04', streakDays: 4, streakAtRisk: false });

    const before = t.snapshots.length;
    t.engine.tick();
    expect(t.snapshots.length).toBe(before);

    t.at('2026-10-05T00:05:00Z');
    t.engine.tick();
    const latest = t.snapshots.at(-1)!;
    expect(t.snapshots.length).toBe(before + 1);
    expect(latest.derived).toMatchObject({ today: '2026-10-05', streakDays: 4, streakAtRisk: true });

    t.at('2026-10-06T00:05:00Z');
    t.engine.tick();
    expect(t.snapshots.at(-1)!.derived).toMatchObject({ today: '2026-10-06', streakDays: 0 });
  });

  it('follows the computer time zone at start-up instead of the one saved earlier', async () => {
    const state = createInitialState('Asia/Tokyo');
    const storage = new MemoryStorage(state);
    const engine = new Engine({ storage, agent: new HeuristicAgent(), timezone: 'America/New_York' });
    await engine.init();
    expect(engine.snapshot().state.settings.timezone).toBe('America/New_York');
  });
});

describe('degraded agent', () => {
  it('tells the user once per half hour that it fell back to basic parsing', async () => {
    const t = await ready();
    t.engine.noteDegraded();
    t.engine.noteDegraded();
    expect(t.notifications.filter((n) => n.kind === 'degraded')).toHaveLength(1);
    t.at('2026-10-04T10:31:00Z');
    t.engine.noteDegraded();
    expect(t.notifications.filter((n) => n.kind === 'degraded')).toHaveLength(2);
  });
});
