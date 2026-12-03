import { expect, it, vi } from 'vitest';
import { Engine, HeuristicAgent, MemoryStorage, createInitialState } from '../src';

async function open(storage = new MemoryStorage()) {
  const engine = new Engine({ storage, agent: new HeuristicAgent(), timezone: 'UTC' });
  await engine.init();
  return engine;
}

it('uses the first checklist item as a clean note title for review', async () => {
  const engine = await open();
  const note = await engine.previewNote({ text: '- [ ] Review pull request' });
  expect(note.title).toBe('Review pull request');
});

it('warns on failed persistence, then retries the latest state without duplicating XP', async () => {
  const storage = new MemoryStorage();
  const engine = await open(storage);
  const save = vi.spyOn(storage, 'save').mockRejectedValueOnce(new Error('disk full')).mockRejectedValueOnce(new Error('disk full'));
  const task = engine.addTask({ title: 'Ship the beta' });
  await engine.flush();
  expect(engine.snapshot().runtime.saveFailed).toBe(true);
  engine.completeTask(task.id);
  await engine.flush();
  expect(engine.snapshot().runtime.saveFailed).toBe(true);
  await engine.retrySave();
  expect(engine.snapshot().runtime.saveFailed).toBe(false);
  const restored = (await open(storage)).snapshot().state;
  expect(restored.tasks[0]?.status).toBe('done');
  expect(restored.progress.totalCompleted).toBe(1);
  expect(restored.progress.xp).toBe(engine.snapshot().state.progress.xp);
  await engine.retrySave();
  expect(save).toHaveBeenCalledTimes(3);
});

it('automatically retries a failed write on the next tick', async () => {
  const storage = new MemoryStorage();
  vi.spyOn(storage, 'save').mockRejectedValueOnce(new Error('temporary failure'));
  const engine = await open(storage);
  engine.addTask({ title: 'Keep this' });
  await engine.flush();
  engine.tick();
  await engine.flush();
  expect(storage.state?.tasks[0]?.title).toBe('Keep this');
  expect(engine.snapshot().runtime.saveFailed).toBe(false);
});

it('skips onboarding without sample data, then awards a single real completion on replay', async () => {
  const storage = new MemoryStorage();
  const engine = await open(storage);
  expect(engine.snapshot().state.welcome.status).toBe('new');
  engine.finishWelcome(' Pip ', false);
  await engine.flush();
  expect(engine.snapshot().state.welcome).toEqual({ name: 'Pip', status: 'skipped' });
  expect(engine.snapshot().state.tasks).toHaveLength(0);
  const returning = await open(storage);
  returning.finishWelcome('Pip', true);
  const xp = returning.snapshot().state.progress.xp;
  expect(xp).toBeGreaterThan(0);
  await returning.flush();
  const replay = await open(storage);
  replay.finishWelcome('Bean', true);
  replay.finishWelcome('Bean', false);
  expect(replay.snapshot().state.welcome).toEqual({ name: 'Bean', status: 'completed' });
  expect(replay.snapshot().state.tasks).toHaveLength(1);
  expect(replay.snapshot().state.tasks[0]).toMatchObject({ title: 'Take a tour of Islet', status: 'done' });
  expect(replay.snapshot().state.progress.xp).toBe(xp);
});

it('does not interrupt a returning v0.1 user or change their progress', async () => {
  const legacy = createInitialState('UTC');
  Reflect.deleteProperty(legacy, 'welcome');
  legacy.progress.xp = 350;
  legacy.settings.focusMode = true;
  const state = (await open(new MemoryStorage(legacy))).snapshot().state;
  expect(state.welcome).toEqual({ name: 'Islet', status: 'skipped' });
  expect(state.progress.xp).toBe(350);
  expect(state.settings.focusMode).toBe(true);
});
