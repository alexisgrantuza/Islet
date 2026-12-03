import { Engine, HeuristicAgent, MemoryStorage, runScenario, seedDemoState } from '@islet/core';
import type { ActionId, NewTaskInput, Scenario, Settings, Snapshot, TaskPatch } from '@islet/core';
import type { ClientEvent, ConfigPatch, ConfigStatus, IsletClient } from './client';
import type { NoteInput, NotePreview, NoteSelection } from '@islet/core';
import type { FocusAction } from '@islet/core';

/** Runs the whole engine inside the page with sample data, so the experience can be tried without installing anything. */
export class LocalClient implements IsletClient {
  readonly mode = 'demo' as const;
  readonly canSimulate = true;
  private current: Snapshot | null = null;
  private readonly listeners = new Set<(event: ClientEvent) => void>();
  private readonly ticker: ReturnType<typeof setInterval>;
  private readonly stopFocusClock: () => void;

  private constructor(private readonly engine: Engine) {
    engine.subscribe((event) => {
      if (event.type === 'snapshot') this.current = event.snapshot;
      for (const listener of this.listeners) listener(event);
    });
    this.ticker = setInterval(() => engine.tick(), 30_000);
    this.stopFocusClock = engine.startFocusClock();
  }

  static async create(): Promise<LocalClient> {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const engine = new Engine({
      storage: new MemoryStorage(seedDemoState(new Date(), timezone)),
      agent: new HeuristicAgent(),
      timezone,
      onError: (error) => console.error(error),
    });
    await engine.init();
    return new LocalClient(engine);
  }

  snapshot(): Snapshot | null {
    return this.current ?? this.engine.snapshot();
  }

  retrySave(): Promise<void> {
    return this.engine.retrySave();
  }

  async focus(action: FocusAction): Promise<void> {
    this.engine.focus(action);
  }

  async finishWelcome(name: string, complete: boolean): Promise<void> {
    this.engine.finishWelcome(name, complete);
  }

  subscribe(listener: (event: ClientEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async addNote(input: NoteInput): Promise<void> {
    await this.engine.addNote(input);
  }

  previewNote(input: NoteInput): Promise<NotePreview> {
    return this.engine.previewNote(input);
  }

  async confirmNote(id: string, tasks: NoteSelection[]): Promise<void> {
    this.engine.confirmNote(id, tasks);
  }

  async cancelNote(id: string): Promise<void> {
    this.engine.cancelNote(id);
  }

  async addTask(input: NewTaskInput): Promise<void> {
    this.engine.addTask(input);
  }

  async updateTask(id: string, patch: TaskPatch): Promise<void> {
    this.engine.updateTask(id, patch);
  }

  async completeTask(id: string): Promise<void> {
    this.engine.completeTask(id, { by: 'user' });
  }

  async reopenTask(id: string): Promise<void> {
    this.engine.reopenTask(id);
  }

  async dismissTask(id: string): Promise<void> {
    this.engine.dismissTask(id);
  }

  async restoreTask(id: string): Promise<void> {
    this.engine.restoreTask(id);
  }

  async resolveProposal(id: string, accept: boolean): Promise<void> {
    this.engine.resolveProposal(id, accept);
  }

  async act(notificationId: string, action: ActionId): Promise<void> {
    this.engine.act(notificationId, action);
  }

  async setSettings(patch: Partial<Settings>): Promise<void> {
    this.engine.setSettings(patch);
  }

  async getConfig(): Promise<ConfigStatus | null> {
    return null;
  }

  async setConfig(_patch: ConfigPatch): Promise<ConfigStatus> {
    throw new Error('Connections can be set up in the desktop app.');
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    return { ok: false, message: 'The demo has no model connection. Run the desktop app or the local service to connect one.' };
  }

  async pollNow(): Promise<void> {}

  async simulate(scenario: Scenario): Promise<void> {
    await runScenario(this.engine, scenario);
  }

  dispose(): void {
    clearInterval(this.ticker);
    this.stopFocusClock();
    this.listeners.clear();
  }
}
