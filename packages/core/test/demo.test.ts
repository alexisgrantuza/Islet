import { describe, expect, it } from 'vitest';
import { HeuristicAgent } from '../src/agent/heuristic';
import { SCENARIOS, runScenario, seedDemoState } from '../src/demo';
import { Engine } from '../src/engine';
import { MemoryStorage } from '../src/storage';
import type { IslandNotification } from '../src/types';

const NOW = new Date('2026-10-07T13:00:00Z'); // Wednesday

async function demo() {
  const engine = new Engine({
    storage: new MemoryStorage(seedDemoState(NOW, 'UTC')),
    agent: new HeuristicAgent(),
    clock: () => NOW,
    rng: () => 0,
    timezone: 'UTC',
  });
  const notifications: IslandNotification[] = [];
  engine.subscribe((e) => e.type === 'notification' && notifications.push(e.notification));
  await engine.init();
  return { engine, notifications };
}

describe('demo scenarios', () => {
  it('seeds a believable starting point', async () => {
    const { engine } = await demo();
    const snap = engine.snapshot();
    expect(snap.state.tasks.filter((t) => t.status === 'open')).toHaveLength(5);
    expect(snap.derived).toMatchObject({ level: 2, stage: 1, streakDays: 4 });
  });

  it('reads the sample note into five new tasks', async () => {
    const { engine, notifications } = await demo();
    await runScenario(engine, 'sample-note', NOW);
    expect(engine.snapshot().state.tasks.filter((t) => t.status === 'open')).toHaveLength(10);
    expect(notifications.at(-1)!.text).toContain('Found 5 tasks');
  });

  it('completes the linked task automatically and still works when run twice', async () => {
    const { engine, notifications } = await demo();
    await runScenario(engine, 'pr-merged', NOW);
    expect(notifications.at(-1)).toMatchObject({ kind: 'task-completed', mood: 'celebrating' });
    await runScenario(engine, 'pr-merged', new Date(NOW.getTime() + 1000));
    expect(notifications.filter((n) => n.kind === 'task-completed')).toHaveLength(2);
  });

  it('asks about the unsure PR', async () => {
    const { engine, notifications } = await demo();
    await runScenario(engine, 'pr-suggest', NOW);
    expect(notifications.at(-1)).toMatchObject({ kind: 'completion-proposal' });
  });

  it('waits for confirmation before finishing a call when the meeting ends', async () => {
    const { engine, notifications } = await demo();
    await runScenario(engine, 'meeting-ended', NOW);
    expect(notifications.at(-1)!.text).toContain('Proposal sync with Dana');
    expect(notifications.at(-1)!.kind).toBe('completion-proposal');
    expect(engine.snapshot().state.tasks.find((t) => t.title.includes('Call with Dana'))?.status).toBe('open');
    engine.act(notifications.at(-1)!.id, 'accept');
    expect(engine.snapshot().state.tasks.find((t) => t.title.includes('Call with Dana'))?.status).toBe('done');
  });

  it('raises a deadline alert, a streak nudge and a degraded notice', async () => {
    const { engine, notifications } = await demo();
    await runScenario(engine, 'deadline', NOW);
    expect(notifications.at(-1)).toMatchObject({ kind: 'deadline', mood: 'alert' });
    await runScenario(engine, 'streak-risk', NOW);
    expect(notifications.at(-1)).toMatchObject({ kind: 'streak-risk', mood: 'alert' });
    await runScenario(engine, 'degraded', NOW);
    expect(notifications.at(-1)).toMatchObject({ kind: 'degraded' });
  });

  it('levels the mascot up with one celebration', async () => {
    const { engine, notifications } = await demo();
    await runScenario(engine, 'level-up', NOW);
    const celebrations = notifications.filter((n) => n.kind === 'task-completed');
    expect(celebrations).toHaveLength(1);
    expect(celebrations[0]!.text).toContain('Level 3!');
    expect(engine.snapshot().derived.stage).toBe(2);
  });

  it('runs every listed scenario without throwing', async () => {
    for (const s of SCENARIOS) {
      const { engine } = await demo();
      await expect(runScenario(engine, s.id, NOW)).resolves.toBeUndefined();
    }
  });
});
