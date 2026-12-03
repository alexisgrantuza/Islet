import { describe, expect, it, vi } from 'vitest';
import { Engine, HeuristicAgent, MemoryStorage, createInitialState } from '../src';

const prefs = { focusMinutes: 25, breakMinutes: 5, goalMinutes: 120, reminders: true };
async function setup(storage = new MemoryStorage(), start = '2026-12-03T15:00:00Z') {
  let now = Date.parse(start);
  const engine = new Engine({ storage, agent: new HeuristicAgent(), timezone: 'Asia/Shanghai', clock: () => new Date(now) });
  await engine.init();
  const state = () => engine.snapshot().state;
  const current = () => state().focus.current!;
  const advance = (seconds: number) => { now += seconds * 1000; };
  const run = (minutes = 25, goal = 120) => {
    engine.focus({ type: 'start', preferences: { ...prefs, focusMinutes: minutes, goalMinutes: goal } });
    return current().id;
  };
  return { engine, state, current, advance, run, storage };
}

describe('focus timer', () => {
  it('restores a completed result through a failed write without granting another reward', async () => {
    const { engine, current, storage, advance, run } = await setup();
    const id = run(25, 25);
    await engine.flush();
    vi.spyOn(storage, 'save').mockRejectedValueOnce(new Error('disk full'));
    advance(1500);
    engine.focus({ type: 'stop', id });
    await engine.flush();
    expect(engine.snapshot().runtime.saveFailed).toBe(true);
    await engine.retrySave();
    expect(current().status).toBe('completed');
    const restarted = await setup(storage);
    restarted.engine.tick();
    expect(restarted.state().progress.xp).toBe(20);
    expect(restarted.state().focus.history).toHaveLength(1);
    expect(restarted.current().id).toBe(id);
    restarted.engine.focus({ type: 'finish', id });
    expect(restarted.state().focus.current).toBeNull();
  });

  it('shows the optional break reminder on the island and ignores repeated break clicks', async () => {
    const { engine, run, advance, current } = await setup();
    const messages: Array<{ id: string; text: string }> = [];
    engine.subscribe(event => {
      if (event.type === 'notification' && event.notification.kind === 'focus-ended') messages.push(event.notification);
    });
    run(1);
    advance(60);
    engine.tick();
    expect(messages[0]!.text).toMatch(/water/i);
    engine.act(messages[0]!.id, 'break');
    const rest = current();
    engine.act(messages[0]!.id, 'break');
    expect(current().id).toBe(rest.id);
    expect(rest.kind).toBe('break');
    engine.focus({ type: 'stop', id: rest.id });
    engine.focus({ type: 'start', preferences: { ...prefs, focusMinutes: 1, reminders: false } });
    advance(60);
    engine.tick();
    expect(messages[1]!.text).not.toMatch(/water/i);
  });

  it('keeps focus history and task XP independent when a linked task finishes mid-session', async () => {
    const { engine, state, current, advance } = await setup();
    const task = engine.addTask({ title: 'Ship it' });
    engine.focus({ type: 'start', taskId: task.id, preferences: prefs });
    engine.completeTask(task.id);
    advance(1500);
    engine.tick();
    expect(current().taskTitle).toBe(task.title);
    expect(state().progress.totalCompleted).toBe(1);
    engine.reopenTask(task.id);
    expect(state().progress.xp).toBe(5);
    expect(state().focus.history).toHaveLength(1);
  });

  it('migrates existing profiles with the default daily goal and preserves work', async () => {
    const legacy = createInitialState('UTC');
    Reflect.deleteProperty(legacy, 'focus');
    legacy.progress.xp = 901;
    legacy.settings.focusMode = true;
    const { state } = await setup(new MemoryStorage(legacy));
    expect(state().focus).toMatchObject({ current: null, history: [], preferences: { goalMinutes: 120 } });
    expect(state().progress.xp).toBe(901);
    expect(state().settings.focusMode).toBe(true);
  });

  it.each([[1, 0], [4, 0], [5, 2], [24, 2], [25, 5], [49, 5], [50, 10], [180, 10]])(
    'awards %i minutes exactly once and keeps task streaks separate', async (minutes, xp) => {
      const { engine, advance, current, run, state } = await setup();
      const id = run(minutes);
      advance(minutes * 60);
      engine.tick();
      engine.tick();
      expect(current()).toMatchObject({ status: 'completed', xp, goalXp: minutes >= 120 ? 15 : 0 });
      expect(state().progress).toMatchObject({ xp: xp + current().goalXp, totalCompleted: 0, streak: { current: 0 } });
      expect(state().focus.history).toHaveLength(1);
      engine.focus({ type: 'finish', id });
      expect(state().focus.current).toBeNull();
    },
  );

  it('keeps one active timer and excludes pauses, including after a checkpoint and restart', async () => {
    const { engine, advance, run, storage, current } = await setup();
    const id = run();
    expect(() => run()).toThrow();
    advance(17.5);
    engine.focus({ type: 'pause', id });
    advance(3600);
    engine.tick();
    expect(current().elapsedMs).toBe(17500);
    engine.focus({ type: 'resume', id });
    advance(30);
    engine.tick();
    await engine.flush();
    const restored = await setup(storage, '2026-12-05T00:00:00Z');
    expect(restored.current()).toMatchObject({ id, status: 'paused', elapsedMs: 47500 });
    restored.engine.focus({ type: 'resume', id });
    restored.advance(1452.5);
    restored.engine.tick();
    expect(restored.current().status).toBe('completed');
    expect(restored.state().progress.xp).toBe(5);
  });

  it('rewards the goal once per local day and offers breaks without starting them', async () => {
    const { engine, run, current, advance, state } = await setup(undefined, '2026-12-03T15:40:00Z');
    const id = run(5, 5);
    advance(300);
    engine.tick();
    expect(current()).toMatchObject({ status: 'completed', kind: 'focus', goalXp: 15, day: '2026-12-03' });
    engine.focus({ type: 'break', id });
    expect(current()).toMatchObject({ kind: 'break', status: 'running' });
    advance(300);
    engine.tick();
    expect(current()).toMatchObject({ xp: 0, goalXp: 0, status: 'completed' });
    engine.focus({ type: 'again', id: current().id });
    advance(300);
    engine.tick();
    expect(current().goalXp).toBe(0);
    engine.focus({ type: 'again', id: current().id });
    advance(300);
    engine.tick();
    expect(current()).toMatchObject({ day: '2026-12-04', goalXp: 15 });
    expect(state().progress.xp).toBe(36);
  });

  it('retains the linked title when work is dismissed and never finishes tasks for the user', async () => {
    const { engine, current, advance, state } = await setup();
    const { id } = engine.addTask({ title: 'Refine UI' });
    engine.focus({ type: 'start', taskId: id, preferences: prefs });
    engine.dismissTask(id);
    advance(1500);
    engine.tick();
    expect(current()).toMatchObject({ taskId: id, taskTitle: 'Refine UI', status: 'completed' });
    expect(state().tasks[0]!.status).toBe('dismissed');
    engine.focus({ type: 'again', id: current().id });
    expect(current().taskId).toBeUndefined();
    expect(state().focus.history[0]!.taskId).toBe(id);
  });

  it('holds routine notices during work and honors manual quiet mode independently', async () => {
    const { engine, state, advance, run } = await setup();
    const events: string[] = [];
    engine.subscribe(e => { if (e.type === 'notification') events.push(e.notification.kind); });
    const id = run();
    engine.completeTask(engine.addTask({ title: 'Done' }).id);
    expect(events).toEqual([]);
    expect(state().settings.focusMode).toBe(false);
    engine.setSettings({ focusMode: true });
    advance(1500);
    engine.tick();
    expect(state().settings.focusMode).toBe(true);
    expect(events).toEqual(['focus-ended']);
    engine.focus({ type: 'finish', id });
    engine.setSettings({ focusMode: false });
    expect(events).toEqual(['focus-ended', 'digest']);
  });

  it('rejects invalid preferences and stale actions while cancelling without XP', async () => {
    const { engine, advance, run, state } = await setup();
    for (const minutes of [0, 2.5, 181]) expect(() => run(minutes)).toThrow();
    for (const patch of [{ breakMinutes: 61 }, { breakMinutes: 0 }, { goalMinutes: 1441 }, { goalMinutes: 0 }]) {
      expect(() => engine.focus({ type: 'preferences', preferences: { ...prefs, ...patch } })).toThrow();
    }
    const id = run();
    advance(1300);
    engine.focus({ type: 'stop', id });
    expect(state().focus.current).toBeNull();
    expect(state().focus.history[0]).toMatchObject({ status: 'cancelled', xp: 0 });
    run();
    expect(() => engine.focus({ type: 'stop', id })).toThrow();
    expect(state().progress.xp).toBe(0);
  });

  it('completes on time between ticks and avoids per-second writes', async () => {
    vi.useFakeTimers();
    try {
      const storage = new MemoryStorage();
      const save = vi.spyOn(storage, 'save');
      const engine = new Engine({ storage, agent: new HeuristicAgent() });
      await engine.init();
      const dispose = engine.startFocusClock();
      engine.focus({ type: 'start', preferences: { ...prefs, focusMinutes: 1 } });
      await vi.advanceTimersByTimeAsync(59000);
      expect(save).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(engine.snapshot().state.focus.current?.status).toBe('completed');
      expect(save).toHaveBeenCalledTimes(2);
      dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
