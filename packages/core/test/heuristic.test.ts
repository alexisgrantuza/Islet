import { describe, expect, it } from 'vitest';
import { FallbackAgent } from '../src/agent/fallback';
import { HeuristicAgent, extractTasksHeuristic, matchCompletionsHeuristic, scoreEventForTask } from '../src/agent/heuristic';
import type { Agent } from '../src/agent/types';
import type { ExternalEvent } from '../src/types';

const NOW = new Date('2026-10-04T10:00:00Z');
const base = { title: 'Notes', now: NOW, timezone: 'UTC', openTasks: [] as Array<{ id: string; title: string }> };

function extract(text: string, openTasks: Array<{ id: string; title: string }> = []) {
  return extractTasksHeuristic({ ...base, text, openTasks });
}

const MEETING_NOTES = `# Kickoff with Acme — Oct 3

Attendees: Dana, Sam, Priya

Discussion
- Budget is approved at $40k
- Timeline is tight, launch targeted for Nov

## Action items
- Dana to send the signed contract by Friday
- [ ] Prepare the kickoff deck for Monday 9am
- Priya: set up the shared Slack channel
- Fix login redirect bug https://github.com/acme/web/pull/142 (urgent)
- [x] Already sent the invoice

## Notes
- Sam mentioned the competitor launched last week
- Review of Q3 numbers went well
`;

describe('extractTasksHeuristic: structured meeting notes', () => {
  const tasks = extract(MEETING_NOTES);

  it('finds exactly the action items and ignores discussion', () => {
    expect(tasks.map((t) => t.title)).toEqual([
      'Send the signed contract',
      'Prepare the kickoff deck',
      'Set up the shared Slack channel',
      'Fix login redirect bug acme/web#142',
    ]);
  });

  it('assigns owners, due dates and priority', () => {
    expect(tasks[0]).toMatchObject({ due: '2026-10-09', details: 'Owner: Dana' });
    expect(tasks[1]).toMatchObject({ due: '2026-10-05T09:00' });
    expect(tasks[2]).toMatchObject({ details: 'Owner: Priya' });
    expect(tasks[3]).toMatchObject({ priority: 'high', links: ['https://github.com/acme/web/pull/142'] });
  });

  it('skips items that are already checked off', () => {
    expect(tasks.some((t) => /invoice/i.test(t.title))).toBe(false);
  });
});

describe('extractTasksHeuristic: free-form prose', () => {
  const tasks = extract(
    "Quick sync with Sam. I need to email the vendor about the delay tomorrow. We should also update the pricing page. Don't forget to book flights for the offsite by Oct 20! Nothing else.",
  );

  it('turns commitments into tasks and drops filler', () => {
    expect(tasks.map((t) => t.title)).toEqual([
      'Email the vendor about the delay',
      'Update the pricing page',
      'Book flights for the offsite',
    ]);
    expect(tasks[0]!.due).toBe('2026-10-05');
    expect(tasks[2]!.due).toBe('2026-10-20');
  });
});

describe('extractTasksHeuristic: guards against noise', () => {
  it('ignores statements that merely start with a verb-like noun', () => {
    expect(extract('- Review of Q3 numbers went well\n- Update on hiring: two offers out\n- Call with Dana went great')).toEqual([]);
  });

  it('ignores status statements that open with a verb-like noun', () => {
    expect(extract('- Launch targeted for November\n- Budget approved at $40k\n- Release scheduled for Friday')).toEqual([]);
    // A participle after the verb is fine when it modifies a noun: "updated deck", not "targeted for".
    expect(extract('- Send updated deck to Sam').map((t) => t.title)).toEqual(['Send updated deck to Sam']);
  });

  it('ignores questions and one-word bullets', () => {
    expect(extract('- Should we update the roadmap?\n- Done')).toEqual([]);
  });

  it('removes duplicates inside a note', () => {
    const tasks = extract('- [ ] Send the deck\n- [ ] send the deck.\n- [ ] Send deck');
    expect(tasks).toHaveLength(1);
  });

  it('flags tasks that repeat an open one instead of dropping them silently', () => {
    const tasks = extract('- [ ] Update the pricing page', [{ id: 't1', title: 'Update pricing page' }]);
    expect(tasks[0]).toMatchObject({ duplicateOf: 't1' });
  });

  it('does not treat unrelated "Action" words as a section heading', () => {
    expect(extract('Actions speak louder than words, according to Sam in the meeting today.\n- Budget looks fine')).toEqual([]);
  });

  it('handles empty and whitespace-only notes', () => {
    expect(extract('')).toEqual([]);
    expect(extract('   \n\n  ')).toEqual([]);
  });

  it('caps runaway output', () => {
    const many = Array.from({ length: 200 }, (_, i) => `- [ ] Task number ${i} alpha${i}`).join('\n');
    expect(extract(many).length).toBeLessThanOrEqual(50);
  });
});

describe('extractTasksHeuristic: effort and priority', () => {
  it('infers small, large and urgent work from wording', () => {
    const tasks = extract('- [ ] Quickly reply to Sam ASAP\n- [ ] Migrate the billing database\n- [ ] Write the quarterly summary\n- [ ] Tidy desk someday');
    expect(tasks.map((t) => [t.effort, t.priority])).toEqual([
      ['S', 'high'],
      ['L', 'normal'],
      ['M', 'normal'],
      ['M', 'low'],
    ]);
  });
});

const prMerged = (over: Partial<ExternalEvent> = {}): ExternalEvent => ({
  id: 'github:acme/web#142',
  source: 'github',
  kind: 'pr_merged',
  title: 'Fix login redirect loop on Safari',
  at: '2026-10-04T09:00:00Z',
  repo: 'acme/web',
  number: 142,
  url: 'https://github.com/acme/web/pull/142',
  ...over,
});

const task = (id: string, title: string, extra: { links?: string[]; details?: string } = {}) => ({
  id,
  title,
  links: extra.links ?? [],
  ...(extra.details ? { details: extra.details } : {}),
});

describe('scoreEventForTask', () => {
  it('is nearly certain when the task links to the PR', () => {
    const s = scoreEventForTask(prMerged(), task('a', 'Merge the fix', { links: ['https://github.com/acme/web/pull/142'] }));
    expect(s?.confidence).toBeGreaterThanOrEqual(0.95);
  });

  it('recognises owner/repo#number shorthand in the title', () => {
    expect(scoreEventForTask(prMerged(), task('a', 'Land acme/web#142'))?.confidence).toBeGreaterThanOrEqual(0.95);
  });

  it('keeps bare numbers in the confirmation range', () => {
    const s = scoreEventForTask(prMerged({ repo: undefined, url: undefined }), task('a', 'Land #142'));
    expect(s?.confidence).toBeGreaterThanOrEqual(0.5);
    expect(s?.confidence).toBeLessThan(0.85);
  });

  it('ignores conflicting references even when the title matches exactly', () => {
    const event = prMerged();
    for (const ref of ['acme/mobile#142', 'acme/web#1420', '#143', 'https://github.com/acme/web/issues/142']) {
      expect(scoreEventForTask(event, task('a', event.title, { details: ref }))).toBeUndefined();
    }
  });

  it('does not treat identical wording as a link', () => {
    const event = prMerged();
    expect(scoreEventForTask(event, task('a', event.title))?.confidence).toBeLessThan(0.85);
  });

  it('asks rather than assumes when only the wording overlaps', () => {
    const s = scoreEventForTask(prMerged(), task('a', 'Fix login redirect bug'));
    expect(s?.confidence).toBeGreaterThan(0.5);
    expect(s?.confidence).toBeLessThan(0.85);
  });

  it('asks about a meeting-style task when the matching meeting ends', () => {
    const meeting: ExternalEvent = { id: 'gcal:1', source: 'gcal', kind: 'meeting_ended', title: 'Sync with Dana', at: '2026-10-04T09:30:00Z' };
    const s = scoreEventForTask(meeting, task('a', 'Call with Dana about proposal'));
    expect(s?.confidence).toBeGreaterThanOrEqual(0.5);
    expect(s?.confidence).toBeLessThan(0.85);
  });

  it('does not let a shared name complete an unrelated non-meeting task', () => {
    const lunch: ExternalEvent = { id: 'gcal:2', source: 'gcal', kind: 'meeting_ended', title: 'Lunch with Dana', at: '2026-10-04T09:30:00Z' };
    expect(scoreEventForTask(lunch, task('a', 'Send proposal to Dana'))).toBeUndefined();
  });

  it('returns nothing for unrelated work', () => {
    expect(scoreEventForTask(prMerged(), task('a', 'Buy milk'))).toBeUndefined();
  });
});

describe('matchCompletionsHeuristic', () => {
  it('asks once when two open tasks link to the same item', () => {
    const openTasks = [
      task('review', 'Review acme/web#142'),
      task('ship', 'Ship it', { links: ['https://github.com/ACME/web/pull/142'] }),
    ];
    const matches = matchCompletionsHeuristic({ ...base, events: [prMerged()], openTasks });
    expect(matches).toHaveLength(1);
    expect(matches[0]!.confidence).toBeLessThan(0.85);
  });

  it('pairs each event with its single best task and each task at most once', () => {
    const events = [prMerged(), prMerged({ id: 'github:acme/web#150', number: 150, url: 'https://github.com/acme/web/pull/150', title: 'Add dark mode' })];
    const openTasks = [
      task('login', 'Fix login redirect bug'),
      task('dark', 'Add dark mode to settings'),
      task('milk', 'Buy milk'),
    ];
    const matches = matchCompletionsHeuristic({ events, openTasks, now: NOW, timezone: 'UTC' });
    expect(matches.map((m) => [m.eventId, m.taskId])).toEqual(
      expect.arrayContaining([
        ['github:acme/web#142', 'login'],
        ['github:acme/web#150', 'dark'],
      ]),
    );
    expect(new Set(matches.map((m) => m.taskId)).size).toBe(matches.length);
  });
});

describe('HeuristicAgent', () => {
  it('implements the agent contract', async () => {
    const agent = new HeuristicAgent();
    const result = await agent.extractTasks({ ...base, text: '- [ ] Send the deck' });
    expect(result.agent).toBe('offline');
    expect(result.tasks).toHaveLength(1);
    const matched = await agent.matchCompletions({ events: [prMerged()], openTasks: [task('a', 'Land #142')], now: NOW, timezone: 'UTC' });
    expect(matched.matches[0]?.taskId).toBe('a');
  });
});

describe('FallbackAgent', () => {
  const primaryFailing = (): Agent & { calls: number } => ({
    name: 'claude',
    calls: 0,
    async extractTasks() {
      this.calls++;
      throw new Error('boom');
    },
    async matchCompletions() {
      this.calls++;
      throw new Error('boom');
    },
  });

  it('falls back, reports once, and honours the cooldown', async () => {
    let now = 0;
    const errors: unknown[] = [];
    const primary = primaryFailing();
    const agent = new FallbackAgent(primary, new HeuristicAgent(), { clock: () => now, cooldownMs: 1000, onDegrade: (e) => errors.push(e) });

    const first = await agent.extractTasks({ ...base, text: '- [ ] Send the deck' });
    expect(first.agent).toBe('offline');
    expect(agent.name).toBe('offline');
    expect(errors).toHaveLength(1);

    await agent.extractTasks({ ...base, text: '- [ ] Send the deck' });
    expect(primary.calls).toBe(1);

    now = 1500;
    await agent.extractTasks({ ...base, text: '- [ ] Send the deck' });
    expect(primary.calls).toBe(2);
  });

  it('returns to the primary after it recovers', async () => {
    let now = 0;
    let healthy = false;
    const primary: Agent = {
      name: 'claude',
      async extractTasks() {
        if (!healthy) throw new Error('down');
        return { tasks: [], summary: 'ok', agent: 'claude' };
      },
      async matchCompletions() {
        return { matches: [], agent: 'claude' };
      },
    };
    const agent = new FallbackAgent(primary, new HeuristicAgent(), { clock: () => now, cooldownMs: 100 });
    await agent.extractTasks({ ...base, text: 'x' });
    expect(agent.name).toBe('offline');
    healthy = true;
    now = 200;
    const result = await agent.extractTasks({ ...base, text: 'x' });
    expect(result.agent).toBe('claude');
    expect(agent.name).toBe('claude');
  });
});
