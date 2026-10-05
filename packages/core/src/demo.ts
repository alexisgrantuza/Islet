import type { Engine } from './engine';
import * as copy from './notifications';
import { createInitialState } from './storage';
import { addDays, dayKey, localParts, toDueString, weekdayOf } from './time';
import type { AppState, ExternalEvent, Task } from './types';

export type Scenario =
  | 'sample-note'
  | 'pr-merged'
  | 'pr-suggest'
  | 'meeting-ended'
  | 'deadline'
  | 'streak-risk'
  | 'level-up'
  | 'degraded';

export const SCENARIOS: Array<{ id: Scenario; label: string; hint: string }> = [
  { id: 'sample-note', label: 'Upload meeting notes', hint: 'The agent turns notes into tasks' },
  { id: 'pr-merged', label: 'PR merged (linked)', hint: 'Detected as done, automatically' },
  { id: 'pr-suggest', label: 'PR merged (unsure)', hint: 'The agent asks before completing' },
  { id: 'meeting-ended', label: 'Meeting ended', hint: 'A calendar event finishes' },
  { id: 'deadline', label: 'Deadline approaching', hint: 'Alert state' },
  { id: 'streak-risk', label: 'Streak at risk', hint: 'Evening nudge' },
  { id: 'level-up', label: 'Level up', hint: 'Mascot evolves' },
  { id: 'degraded', label: 'Claude unreachable', hint: 'Falls back to offline parsing' },
];

export const SAMPLE_NOTE = `# Acme kickoff

Attendees: Dana, Sam, Priya

## Action items
- Dana to send the signed contract by Friday
- [ ] Prepare the kickoff deck for Monday 9am
- Priya: set up the shared Slack channel
- Follow up with legal about the NDA next week (urgent)
- Book flights for the offsite by end of month

## Notes
- Budget approved at $40k
- Launch targeted for November
`;

const PR_URL = 'https://github.com/acme/web/pull/142';

type DemoTask = Pick<Task, 'title' | 'effort' | 'priority'> & Partial<Pick<Task, 'due' | 'links' | 'details'>>;

function nextWeekday(today: string, weekday: number): string {
  return addDays(today, (weekday - weekdayOf(today) + 7) % 7);
}

export function seedDemoState(now: Date, timezone: string): AppState {
  const state = createInitialState(timezone);
  const today = dayKey(now, timezone);
  const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();
  let n = 0;
  const task = (t: DemoTask, status: Task['status'] = 'open'): Task => ({
    id: `demo_task_${++n}`,
    status,
    createdAt: at(300 - n * 20),
    origin: 'manual',
    links: [],
    ...t,
  });

  const open: DemoTask[] = [
    { title: 'Fix login redirect bug acme/web#142', effort: 'M', priority: 'high', due: today, links: [PR_URL] },
    { title: 'Call with Dana about the proposal', effort: 'S', priority: 'normal', due: today },
    { title: 'Prepare the launch checklist', effort: 'L', priority: 'normal', due: addDays(today, 1) },
    { title: 'Review pricing page copy', effort: 'M', priority: 'normal', due: nextWeekday(addDays(today, 1), 5) },
    { title: "Reply to Sam's email", effort: 'S', priority: 'low' },
  ];
  state.tasks = open.map((t) => task(t));
  for (const [i, title] of ['Send the weekly update', 'Book the team lunch'].entries()) {
    const done = task({ title, effort: 'S', priority: 'normal' }, 'done');
    done.completion = {
      at: at(120 - i * 40),
      by: 'user',
      xp: 11,
      streakBefore: { current: 3, best: 5, lastDay: addDays(today, -1) },
    };
    state.tasks.push(done);
  }
  // Two tasks were finished today, so the streak already counts today.
  state.progress = { xp: 262, totalCompleted: 24, streak: { current: 4, best: 5, lastDay: today } };
  state.integrations = { github: { configured: true }, gcal: { configured: true } };
  state.activity = [
    { id: 'demo_act_1', at: at(40), kind: 'task', text: 'Completed “Book the team lunch” (+11 XP)' },
    { id: 'demo_act_2', at: at(80), kind: 'task', text: 'Completed “Send the weekly update” (+11 XP)' },
  ];
  return state;
}

function inMinutes(now: Date, minutes: number, timezone: string): string {
  const p = localParts(now.getTime() + minutes * 60_000, timezone);
  return toDueString(p.year, p.month, p.day, p.hour, p.minute);
}

function ensureOpenTask(engine: Engine, matches: (t: Task) => boolean, input: { title: string; parse?: boolean }): void {
  if (!engine.snapshot().state.tasks.some((t) => t.status === 'open' && matches(t))) {
    engine.addTask({ ...input, effort: 'M' });
  }
}

/** Plays one scripted situation through the engine, as if the real world had just produced it. */
export async function runScenario(engine: Engine, scenario: Scenario, now: Date = new Date()): Promise<void> {
  const stamp = now.getTime();
  const { timezone, professionalMode } = engine.snapshot().state.settings;
  const event = (e: Omit<ExternalEvent, 'id' | 'at'> & { key: string }): ExternalEvent => {
    const { key, ...rest } = e;
    return { ...rest, id: `demo:${key}:${stamp}`, at: now.toISOString() };
  };

  switch (scenario) {
    case 'sample-note':
      await engine.addNote({ title: 'Acme kickoff', text: SAMPLE_NOTE });
      return;

    case 'pr-merged':
      ensureOpenTask(engine, (t) => t.links.some((l) => l.endsWith('/pull/142')), {
        title: `Fix login redirect bug ${PR_URL}`,
        parse: true,
      });
      await engine.ingestEvents([
        event({ key: 'pr142', source: 'demo', kind: 'pr_merged', title: 'Fix login redirect loop on Safari', repo: 'acme/web', number: 142, url: PR_URL }),
      ]);
      return;

    case 'pr-suggest':
      ensureOpenTask(engine, (t) => /pricing page/i.test(t.title), { title: 'Review pricing page copy' });
      await engine.ingestEvents([
        event({
          key: 'pr150',
          source: 'demo',
          kind: 'pr_merged',
          title: 'Pricing page redesign: new tiers',
          repo: 'acme/web',
          number: 150,
          url: 'https://github.com/acme/web/pull/150',
        }),
      ]);
      return;

    case 'meeting-ended':
      ensureOpenTask(engine, (t) => /dana/i.test(t.title) && /call|meeting|sync/i.test(t.title), {
        title: 'Call with Dana about the proposal',
      });
      await engine.ingestEvents([event({ key: 'meeting', source: 'demo', kind: 'meeting_ended', title: 'Proposal sync with Dana', attendees: 2 })]);
      return;

    case 'deadline':
      engine.addTask({ title: 'Send the invoice to Acme', due: inMinutes(now, 45, timezone), effort: 'S', priority: 'high' });
      engine.tick();
      return;

    case 'streak-risk': {
      const days = Math.max(engine.snapshot().derived.streakDays, 2);
      engine.announce(copy.streakRisk({ professional: professionalMode, pick: (o) => o[0]! }, { days }));
      return;
    }

    case 'level-up': {
      for (let i = 0; i < 60; i++) {
        const { span, into } = engine.snapshot().derived.levelProgress;
        if (span - into <= 60) break;
        engine.completeTask(engine.addTask({ title: `Practice run ${i + 1}`, effort: 'L' }).id, { quiet: true });
      }
      engine.completeTask(engine.addTask({ title: 'Ship the quarterly report', effort: 'L', priority: 'high' }).id);
      return;
    }

    case 'degraded':
      engine.noteDegraded();
      return;
  }
}
