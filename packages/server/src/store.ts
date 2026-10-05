import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AppState, Storage } from '@islet/core';

/** Keeps the app state in one JSON file, written atomically and coalesced so bursts cost a single write. */
export class FileStorage implements Storage {
  private latest: AppState | null = null;
  private inflight: Promise<void> | null = null;

  constructor(
    private readonly file: string,
    private readonly delayMs = 40,
  ) {}

  async load(): Promise<AppState | null> {
    let text: string;
    try {
      text = await readFile(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    try {
      return JSON.parse(text) as AppState;
    } catch {
      // Keep the unreadable file for inspection instead of silently overwriting the user's data.
      await rename(this.file, `${this.file}.corrupt-${Date.now()}`);
      return null;
    }
  }

  save(state: AppState): Promise<void> {
    this.latest = state;
    this.inflight ??= new Promise<void>((resolve, reject) => {
      setTimeout(() => {
        const snapshot = JSON.stringify(this.latest);
        this.inflight = null;
        this.write(snapshot).then(resolve, reject);
      }, this.delayMs);
    });
    return this.inflight;
  }

  private async write(json: string): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, json, { mode: 0o600 });
    await rename(tmp, this.file);
  }
}
