import type { ActionId, ConfigPatch, ConfigStatus, EngineEvent, NewTaskInput, Scenario, Settings, Snapshot, TaskPatch } from '@islet/core';

import type { NoteInput, NotePreview, NoteSelection } from '@islet/core';
import type { FocusAction } from '@islet/core';

export type { ConfigPatch, ConfigStatus };

export type ClientEvent = EngineEvent | { type: 'connection'; online: boolean };

/** Everything the UI needs from the agent; implemented in-browser for the demo and over HTTP for the real app. */
export interface IsletClient {
  readonly mode: 'demo' | 'server';
  readonly canSimulate: boolean;
  snapshot(): Snapshot | null;
  retrySave(): Promise<void>;
  focus(action: FocusAction): Promise<void>;
  finishWelcome(name: string, complete: boolean): Promise<void>;
  subscribe(listener: (event: ClientEvent) => void): () => void;
  addNote(input: NoteInput): Promise<void>;
  previewNote(input: NoteInput): Promise<NotePreview>;
  confirmNote(id: string, tasks: NoteSelection[]): Promise<void>;
  cancelNote(id: string): Promise<void>;
  addTask(input: NewTaskInput): Promise<void>;
  updateTask(id: string, patch: TaskPatch): Promise<void>;
  completeTask(id: string): Promise<void>;
  reopenTask(id: string): Promise<void>;
  dismissTask(id: string): Promise<void>;
  restoreTask(id: string): Promise<void>;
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
