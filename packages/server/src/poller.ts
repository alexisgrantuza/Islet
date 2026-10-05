import type { Engine } from '@islet/core';
import type { Integration } from './integrations/types';
import { IntegrationError } from './integrations/types';

const FIRST_WINDOW_MS = 30 * 60_000;
const MAX_LOOKBACK_MS = 24 * 3_600_000;
const OVERLAP_MS = 2 * 60_000;
const POLL_TIMEOUT_MS = 30_000;
const MAX_BACKOFF_MS = 15 * 60_000;
const SCHEDULER_MS = 15_000;

export interface PollerOptions {
  engine: Engine;
  integrations: () => Integration[];
  clock?: () => Date;
  intervalMs?: Partial<Record<Integration['id'], number>>;
  onError?: (id: Integration['id'], message: string) => void;
}

const DEFAULT_INTERVALS: Record<Integration['id'], number> = { github: 180_000, gcal: 120_000 };

/** Asks each connected tool what happened since it last looked, and hands the answers to the engine. */
export class Poller {
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly nextDue = new Map<string, number>();
  private readonly failures = new Map<string, number>();
  private readonly running = new Set<string>();
  private readonly clock: () => Date;

  constructor(private readonly options: PollerOptions) {
    this.clock = options.clock ?? (() => new Date());
  }

  start(): void {
    this.timer = setInterval(() => this.tick(), SCHEDULER_MS);
    this.timer.unref();
    this.tick();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  /** Forget the schedule for connections that were just changed so they are checked straight away. */
  reset(): void {
    this.nextDue.clear();
    this.failures.clear();
    this.tick();
  }

  async pollNow(): Promise<void> {
    await Promise.all(this.options.integrations().map((i) => this.pollOne(i)));
  }

  private tick(): void {
    const now = this.clock().getTime();
    for (const integration of this.options.integrations()) {
      if ((this.nextDue.get(integration.id) ?? 0) <= now) void this.pollOne(integration);
    }
  }

  private async pollOne(integration: Integration): Promise<void> {
    const { id } = integration;
    if (this.running.has(id)) return;
    this.running.add(id);
    const { engine } = this.options;
    const started = this.clock();
    const previous = engine.snapshot().state.integrations[id];
    const lastOk = previous?.lastPollAt ? Date.parse(previous.lastPollAt) : undefined;
    const since = new Date(Math.max(lastOk !== undefined ? lastOk - OVERLAP_MS : started.getTime() - FIRST_WINDOW_MS, started.getTime() - MAX_LOOKBACK_MS));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), POLL_TIMEOUT_MS);
    try {
      const events = await integration.poll({ since, now: started, signal: controller.signal });
      await engine.ingestEvents(events);
      engine.setIntegrationStatus(id, { configured: true, lastPollAt: started.toISOString() });
      this.failures.delete(id);
      this.nextDue.set(id, started.getTime() + (this.options.intervalMs?.[id] ?? DEFAULT_INTERVALS[id]));
    } catch (error) {
      const message = error instanceof IntegrationError ? error.message : controller.signal.aborted ? 'The request took too long.' : 'Could not reach the service.';
      const failures = (this.failures.get(id) ?? 0) + 1;
      this.failures.set(id, failures);
      const base = this.options.intervalMs?.[id] ?? DEFAULT_INTERVALS[id];
      this.nextDue.set(id, started.getTime() + Math.min(base * 2 ** failures, MAX_BACKOFF_MS));
      engine.setIntegrationStatus(id, { configured: true, ...(previous?.lastPollAt ? { lastPollAt: previous.lastPollAt } : {}), lastError: message });
      this.options.onError?.(id, message);
    } finally {
      clearTimeout(timeout);
      this.running.delete(id);
    }
  }
}
