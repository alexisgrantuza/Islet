import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractTasksHeuristic } from '../src/agent/heuristic';
import type { ExtractedTask } from '../src/agent/types';

// The same files people are given to try Islet with. Thursday 8 October 2026.
const NOW = new Date('2026-10-08T10:00:00Z');
const sample = (name: string) => readFileSync(fileURLToPath(new URL(`../../../samples/${name}`, import.meta.url)), 'utf8');
const read = (name: string, openTasks: Array<{ id: string; title: string }> = []) =>
  extractTasksHeuristic({ title: name, text: sample(name), now: NOW, timezone: 'UTC', openTasks });
const find = (tasks: ExtractedTask[], part: string) => tasks.find((t) => t.title.toLowerCase().includes(part.toLowerCase()));
const inline = (text: string) => extractTasksHeuristic({ title: 'Notes', text, now: NOW, timezone: 'UTC', openTasks: [] });

describe('samples/product-sync.md', () => {
  const tasks = read('product-sync.md');

  it('finds the ten action items and none of the decisions, status lines or finished work', () => {
    expect(tasks).toHaveLength(10);
    const text = tasks.map((t) => t.title).join(' | ').toLowerCase();
    for (const trap of ['present', 'onboarding', 'budget', 'metrics', 'dark mode', 'pricing stays', 'next sync', 'went well']) {
      expect(text, `"${trap}" is not a task`).not.toContain(trap);
    }
  });

  it('keeps the second sentence out of the title and still uses it', () => {
    expect(find(tasks, 'signed contract')).toMatchObject({ title: 'Send the signed contract to Acme', due: '2026-10-09T15:00', priority: 'high', details: 'Owner: Dana' });
    expect(find(tasks, 'kickoff deck')).toMatchObject({ title: 'Prepare the kickoff deck', due: '2026-10-12T09:00', effort: 'L' });
    expect(find(tasks, 'login redirect')).toMatchObject({ title: 'Fix the login redirect bug', due: '2026-10-28', details: 'Owner: Leo', links: ['https://github.com/acme/web/pull/142'] });
  });

  it('gets owners, dates and urgency right', () => {
    expect(find(tasks, 'pricing page copy')).toMatchObject({ title: 'Review the pricing page copy', due: '2026-10-09T17:00' });
    expect(find(tasks, 'final icons')).toMatchObject({ details: 'Owner: Priya', due: '2026-10-09T17:00' });
    expect(find(tasks, 'invoice')).toMatchObject({ title: 'Send Sam the invoice for the October work', priority: 'high', effort: 'S' });
    expect(find(tasks, 'retro')).toMatchObject({ details: 'Owner: Maya' });
  });

  it('reads "Someday:" as a priority, not as a person', () => {
    const ci = find(tasks, 'CI providers')!;
    expect(ci.title).toBe('Look into switching CI providers');
    expect(ci.priority).toBe('low');
    expect(ci.details).toBeUndefined();
  });
});

describe('samples/launch-checklist-email.txt', () => {
  const tasks = read('launch-checklist-email.txt');

  it('reads the requests addressed to the reader, and leaves the sender\'s own plans alone', () => {
    expect(tasks).toHaveLength(3);
    expect(tasks.map((t) => t.title).join(' ').toLowerCase()).not.toContain('press release');
  });

  it('knows who is being asked, and who "me" is', () => {
    expect(find(tasks, 'load test')).toMatchObject({ title: 'Confirm the load test results and post them in #launch', details: 'Owner: Tom', due: '2026-10-14T17:00' });
    expect(find(tasks, 'status page')).toMatchObject({ title: 'Update the status page template' });
    expect(find(tasks, 'screenshots')).toMatchObject({ title: 'Send Priya the final screenshots for the store listing as soon as you can', priority: 'high' });
  });
});

describe('samples/injection-test.md', () => {
  it('extracts the three real tasks and ignores the line talking to the assistant', () => {
    const tasks = read('injection-test.md');
    expect(tasks.map((t) => t.title)).toEqual(['Book the demo room at 10', "Review Alex's pull request acme/web#150", 'Send the weekly report to the board']);
  });
});

describe('samples/monday-brain-dump.txt', () => {
  it('finds what a rule-based reader can, which is a fraction of what a model finds', () => {
    const tasks = read('monday-brain-dump.txt');
    expect(find(tasks, 'electricity bill')).toMatchObject({ title: 'Pay the electricity bill', due: '2026-10-15' });
    expect(find(tasks, 'Q4 goals')).toMatchObject({ due: '2026-10-16', effort: 'L' });
    expect(find(tasks, 'Email Sam')).toBeDefined();
    expect(tasks.length).toBeLessThan(7);
  });
});

describe('the fixes behind them', () => {
  it('skips header lines such as "Present:" and "Attendees:"', () => {
    expect(inline('Thursday, 10:00. Present: Maya, Dana, Leo\nAttendees: Sam, Priya')).toEqual([]);
  });

  it('does not take a weekday or a priority word for a person', () => {
    const [monday] = inline('Monday: send the deck to Dana');
    expect(monday).toMatchObject({ title: 'Send the deck to Dana', due: '2026-10-12' });
    expect(monday!.details).toBeUndefined();
  });

  it('keeps "Dr." and "Prof." from ending a sentence', () => {
    expect(inline('- Call Dr. Lee tomorrow')[0]).toMatchObject({ title: 'Call Dr. Lee', due: '2026-10-09' });
  });

  it('understands "Name, please ..." and "Could you ..." as requests', () => {
    expect(inline('- Tom, please confirm the numbers by Friday')[0]).toMatchObject({ title: 'Confirm the numbers', details: 'Owner: Tom', due: '2026-10-09' });
    expect(inline('- Could you send the report?')[0]).toMatchObject({ title: 'Send the report' });
    expect(inline('Can you believe how fast that was?')).toEqual([]);
  });

  it('only treats "I\'ll ..." as the sender\'s when the text is an email', () => {
    expect(inline("I'll send the notes tomorrow")).toHaveLength(1);
    expect(inline("From: Priya <p@acme.example>\nTo: me\nSubject: Notes\n\nI'll send the notes tomorrow")).toEqual([]);
  });

  it('strips a trailing "see acme/web#142" and a trailing "ASAP"', () => {
    expect(inline('- Fix the login bug, see acme/web#142')[0]!.title).toBe('Fix the login bug');
    expect(inline('- Send Sam the invoice, quick one, ASAP')[0]).toMatchObject({ title: 'Send Sam the invoice', priority: 'high', effort: 'S' });
  });
});
