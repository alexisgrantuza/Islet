import type { AgentName } from '../types';
import type { Agent, ExtractionInput, ExtractionResult, MatchInput, MatchResult } from './types';

export interface FallbackOptions {
  /** Called whenever the primary agent fails and the fallback takes over. */
  onDegrade?: (error: unknown, operation: 'extract' | 'match') => void;
  /** Called when the primary works again after having failed. */
  onRecover?: () => void;
  /** After a failure the primary is not retried for this long. */
  cooldownMs?: number;
  clock?: () => number;
}

/** Runs the primary agent and quietly falls back to a local one when it is unavailable. */
export class FallbackAgent implements Agent {
  private degradedUntil = 0;
  private lastFailed = false;
  private readonly cooldownMs: number;
  private readonly clock: () => number;

  constructor(
    private readonly primary: Agent,
    private readonly fallback: Agent,
    private readonly options: FallbackOptions = {},
  ) {
    this.cooldownMs = options.cooldownMs ?? 60_000;
    this.clock = options.clock ?? Date.now;
  }

  get name(): AgentName {
    return this.lastFailed ? this.fallback.name : this.primary.name;
  }

  async extractTasks(input: ExtractionInput): Promise<ExtractionResult> {
    return this.run('extract', (a) => a.extractTasks(input));
  }

  async matchCompletions(input: MatchInput): Promise<MatchResult> {
    return this.run('match', (a) => a.matchCompletions(input));
  }

  private async run<T>(operation: 'extract' | 'match', call: (agent: Agent) => Promise<T>): Promise<T> {
    if (this.clock() >= this.degradedUntil) {
      try {
        const result = await call(this.primary);
        if (this.lastFailed) this.options.onRecover?.();
        this.lastFailed = false;
        return result;
      } catch (error) {
        this.lastFailed = true;
        this.degradedUntil = this.clock() + this.cooldownMs;
        this.options.onDegrade?.(error, operation);
      }
    }
    return call(this.fallback);
  }
}
