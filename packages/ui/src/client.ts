import type { ActionId, ConfigPatch, ConfigStatus, EngineEvent, NewTaskInput, Scenario, Settings, Snapshot, TaskPatch } from '@islet/core';

export type { ConfigPatch, ConfigStatus };

export type ClientEvent = EngineEvent | { type: 'connection'; online: boolean };

/** Everything the UI needs from the agent; implemented in-browser for the demo and over HTTP for the real app. */
export interface IsletClient {
  readonly mode: 'demo' | 'server';
  readonly canSimulate: boolean;
  snapshot(): Snapshot | null;
  subscribe(listener: (event: ClientEvent) => void): () => void;
  addNote(input: { title?: string; text: string; source?: 'paste' | 'file'; fileName?: string }): Promise<void>;
  addTask(input: NewTaskInput): Promise<void>;
  updateTask(id: string, patch: TaskPatch): Promise<void>;
  completeTask(id: string): Promise<void>;
  reopenTask(id: string): Promise<void>;
  dismissTask(id: string): Promise<void>;
  resolveProposal(id: string, accept: boolean): Promise<void>;
  act(notificationId: string, action: ActionId): Promise<void>;
  setSettings(patch: Partial<Settings>): Promise<void>;
  getConfig(): Promise<ConfigStatus | null>;
  setConfig(patch: ConfigPatch): Promise<ConfigStatus>;
  /** Sends one tiny request to the selected model and reports whether it answered. */
  testConnection(): Promise<{ ok: boolean; message: string }>;
  pollNow(): Promise<void>;
  simulate(scenario: Scenario): Promise<void>;
  dispose(): void;
}
