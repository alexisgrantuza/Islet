import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine, HeuristicAgent, MemoryStorage } from '@islet/core';
import type { ExternalEvent } from '@islet/core';
import { IntegrationError } from '../src/integrations/types';
import type { Integration, PollContext } from '../src/integrations/types';
import { Poller } from '../src/poller';

afterEach(() => vi.useRealTimers());

async function setup() {
  const clock = { now: new Date('2026-10-07T10:00:00Z') };
  const engine = new Engine({ storage: new MemoryStorage(), agent: new HeuristicAgent(), clock: () => clock.now, timezone: 'UTC' });
  await engine.init();
  const calls: PollContext[] = [];
  const behaviour = { run: async (_: PollContext): Promise<ExternalEvent[]> => [] };
  const integration: Integration = {
    id: 'github',
    poll: async (ctx) => {
      calls.push(ctx);
      return behaviour.run(ctx);
    },
  };
  const poller = new Poller({ engine, integrations: () => [integration], clock: () => clock.now });
  return { clock, engine, calls, behaviour, poller, status: () => engine.snapshot().state.integrations.github };
}

describe('Poller', () => {
  it('looks back half an hour the first time, then picks up where it left off with a little overlap', async () => {
    const t = await setup();
    await t.poller.pollNow();
    expect(t.calls[0]!.since.toISOString()).toBe('2026-10-07T09:30:00.000Z');
    expect(t.status()).toEqual({ configured: true, lastPollAt: '2026-10-07T10:00:00.000Z' });

    t.clock.now = new Date('2026-10-07T10:05:00Z');
    await t.poller.pollNow();
    expect(t.calls[1]!.since.toISOString()).toBe('2026-10-07T09:58:00.000Z');
  });

  it('never looks back more than a day, even after a long gap', async () => {
    const t = await setup();
    await t.poller.pollNow();
    t.clock.now = new Date('2026-10-12T10:00:00Z');
    await t.poller.pollNow();
    expect(t.calls[1]!.since.toISOString()).toBe('2026-10-11T10:00:00.000Z');
  });

  it('hands what it finds to the engine, which completes the matching task', async () => {
    const t = await setup();
    t.engine.addTask({ title: 'Ship the fix https://github.com/acme/web/pull/9', parse: true });
    t.behaviour.run = async () => [{ id: 'github:acme/web#9:merged', source: 'github', kind: 'pr_merged', title: 'Fix', at: '2026-10-07T09:55:00Z', repo: 'acme/web', number: 9, url: 'https://github.com/acme/web/pull/9' }];
    await t.poller.pollNow();
    expect(t.engine.snapshot().state.tasks[0]!.status).toBe('done');
  });

  it('records a readable error, keeps the last good time, and recovers on the next success', async () => {
    const t = await setup();
    await t.poller.pollNow();
    t.behaviour.run = async () => {
      throw new IntegrationError('GitHub rejected the token.');
    };
    t.clock.now = new Date('2026-10-07T10:10:00Z');
    await t.poller.pollNow();
    expect(t.status()).toEqual({ configured: true, lastPollAt: '2026-10-07T10:00:00.000Z', lastError: 'GitHub rejected the token.' });

    t.behaviour.run = async () => {
      throw new TypeError('fetch failed: ECONNRESET 10.0.0.1');
    };
    await t.poller.pollNow();
    expect(t.status()?.lastError).toBe('Could not reach the service.');

    t.behaviour.run = async () => [];
    await t.poller.pollNow();
    expect(t.status()).toEqual({ configured: true, lastPollAt: '2026-10-07T10:10:00.000Z' });
  });

  it('does not start a second poll while one is still running', async () => {
    const t = await setup();
    let release!: () => void;
    t.behaviour.run = () => new Promise((resolve) => (release = () => resolve([])));
    const first = t.poller.pollNow();
    await t.poller.pollNow();
    expect(t.calls).toHaveLength(1);
    release();
    await first;
  });

  it('gives up on a request that hangs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const t = await setup();
    t.behaviour.run = (ctx) => new Promise((_, reject) => ctx.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    const pending = t.poller.pollNow();
    await vi.advanceTimersByTimeAsync(31_000);
    await pending;
    expect(t.status()?.lastError).toBe('The request took too long.');
  });
});
