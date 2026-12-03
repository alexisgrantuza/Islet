import type { ActionId, EngineEvent, NewTaskInput, Scenario, Settings, Snapshot, TaskPatch } from '@islet/core';
import type { ClientEvent, ConfigPatch, ConfigStatus, IsletClient } from './client';
import type { NoteInput, NotePreview, NoteSelection } from '@islet/core';
import type { FocusAction } from '@islet/core';

interface StateResponse {
  snapshot: Snapshot;
  dev: boolean;
}

/** Speaks to the local agent service over HTTP and receives live updates over a server-sent event stream. */
export class HttpClient implements IsletClient {
  readonly mode = 'server' as const;
  canSimulate = false;
  private current: Snapshot | null = null;
  private readonly listeners = new Set<(event: ClientEvent) => void>();
  private readonly abort = new AbortController();

  constructor(
    private readonly base: string,
    private readonly token: string,
  ) {}

  /** Fetches the first snapshot (throws if no service is listening) and starts the live stream. */
  async connect(timeoutMs = 2500): Promise<void> {
    const state = await this.request<StateResponse>('GET', '/api/state', undefined, AbortSignal.timeout(timeoutMs));
    if (!state || typeof state !== 'object' || !('snapshot' in state)) throw new Error('Not an Islet service.');
    this.canSimulate = state.dev;
    this.apply(state.snapshot, true);
    void this.stream();
  }

  snapshot(): Snapshot | null {
    return this.current;
  }

  retrySave(): Promise<void> {
    return this.mutate('POST', '/api/save/retry');
  }

  focus(action: FocusAction): Promise<void> {
    return this.mutate('POST', '/api/focus', action);
  }

  finishWelcome(name: string, complete: boolean): Promise<void> {
    return this.mutate('POST', '/api/welcome', { name, complete });
  }

  subscribe(listener: (event: ClientEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async addNote(input: NoteInput): Promise<void> {
    await this.mutate('POST', '/api/notes', input);
  }

  previewNote(input: NoteInput): Promise<NotePreview> {
    return this.request<NotePreview>('POST', '/api/notes/preview', input);
  }

  confirmNote(id: string, tasks: NoteSelection[]): Promise<void> {
    return this.mutate('POST', '/api/notes/confirm', { id, tasks });
  }

  async cancelNote(id: string): Promise<void> {
    await this.request('POST', '/api/notes/cancel', { id });
  }

  addTask(input: NewTaskInput): Promise<void> {
    return this.mutate('POST', '/api/tasks', input);
  }

  updateTask(id: string, patch: TaskPatch): Promise<void> {
    return this.mutate('PATCH', `/api/tasks/${encodeURIComponent(id)}`, patch);
  }

  completeTask(id: string): Promise<void> {
    return this.mutate('POST', `/api/tasks/${encodeURIComponent(id)}/complete`);
  }

  reopenTask(id: string): Promise<void> {
    return this.mutate('POST', `/api/tasks/${encodeURIComponent(id)}/reopen`);
  }

  dismissTask(id: string): Promise<void> {
    return this.mutate('POST', `/api/tasks/${encodeURIComponent(id)}/dismiss`);
  }

  restoreTask(id: string): Promise<void> {
    return this.mutate('POST', `/api/tasks/${encodeURIComponent(id)}/restore`);
  }

  resolveProposal(id: string, accept: boolean): Promise<void> {
    return this.mutate('POST', `/api/proposals/${encodeURIComponent(id)}/${accept ? 'accept' : 'reject'}`);
  }

  act(notificationId: string, action: ActionId): Promise<void> {
    return this.mutate('POST', `/api/notifications/${encodeURIComponent(notificationId)}/actions`, { action });
  }

  setSettings(patch: Partial<Settings>): Promise<void> {
    return this.mutate('PUT', '/api/settings', patch);
  }

  getConfig(): Promise<ConfigStatus | null> {
    return this.request<ConfigStatus>('GET', '/api/config');
  }

  setConfig(patch: ConfigPatch): Promise<ConfigStatus> {
    return this.request<ConfigStatus>('PUT', '/api/config', patch);
  }

  testConnection(): Promise<{ ok: boolean; message: string }> {
    return this.request<{ ok: boolean; message: string }>('POST', '/api/config/test');
  }

  async pollNow(): Promise<void> {
    await this.request('POST', '/api/poll');
  }

  simulate(scenario: Scenario): Promise<void> {
    return this.mutate('POST', '/api/dev/simulate', { scenario });
  }

  dispose(): void {
    this.abort.abort();
    this.listeners.clear();
  }

  private async mutate(method: string, path: string, body?: unknown): Promise<void> {
    const result = await this.request<{ snapshot?: Snapshot }>(method, path, body);
    if (result?.snapshot) this.apply(result.snapshot);
  }

  private async request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const response = await fetch(`${this.base}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(this.token ? { 'x-islet-token': this.token } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: signal ?? this.abort.signal,
    });
    const type = response.headers.get('content-type') ?? '';
    if (!type.includes('application/json')) throw new Error(`Unexpected response from ${path}.`);
    const data = (await response.json()) as T & { error?: string };
    if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status}).`);
    return data;
  }

  private apply(snapshot: Snapshot, force = false): void {
    if (!force && this.current && snapshot.rev <= this.current.rev) return;
    this.current = snapshot;
    this.emit({ type: 'snapshot', snapshot });
  }

  private emit(event: ClientEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private async stream(): Promise<void> {
    let delay = 500;
    while (!this.abort.signal.aborted) {
      try {
        const response = await fetch(`${this.base}/api/events`, {
          headers: this.token ? { 'x-islet-token': this.token } : {},
          signal: this.abort.signal,
        });
        if (!response.ok || !response.body) throw new Error(`Stream failed (${response.status}).`);
        this.emit({ type: 'connection', online: true });
        delay = 500;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let first = true;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let boundary: number;
          while ((boundary = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const parsed = parseBlock(block);
            if (!parsed) continue;
            if (parsed.event === 'snapshot') {
              this.apply(parsed.data as Snapshot, first);
              first = false;
            } else if (parsed.event === 'notification') {
              this.emit({ type: 'notification', notification: parsed.data } as EngineEvent);
            }
          }
        }
      } catch (error) {
        if (this.abort.signal.aborted) return;
        void error;
      }
      this.emit({ type: 'connection', online: false });
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, 5000);
    }
  }
}

function parseBlock(block: string): { event: string; data: unknown } | undefined {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) continue;
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  if (data.length === 0) return undefined;
  try {
    return { event, data: JSON.parse(data.join('\n')) };
  } catch {
    return undefined;
  }
}
