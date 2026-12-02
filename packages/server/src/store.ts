import { readFile, rename } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { AppState, Storage } from '@islet/core';
import { PrivateFile } from './private-file';

/** Keeps the app state in one JSON file, written atomically and coalesced so bursts cost a single write. */
export class FileStorage implements Storage {
  private latest: AppState | null = null;
  private batch: Promise<void> | null = null;
  private pending: Promise<void> = Promise.resolve();
  private readonly disk: PrivateFile;

  constructor(
    file: string,
    private readonly delayMs = 40,
    privateFile?: PrivateFile,
  ) {
    this.disk = privateFile ?? new PrivateFile(file);
  }

  load(): Promise<AppState | null> {
    const read = this.pending.then(() => this.read());
    // The read may quarantine a damaged file. Finish that rename before the next write.
    this.pending = read.then(() => {}, () => {});
    return read;
  }

  private async read(): Promise<AppState | null> {
    await this.disk.prepare();
    let text: string;
    try {
      text = await readFile(this.disk.path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    try {
      return JSON.parse(text) as AppState;
    } catch {
      // Keep the unreadable file for inspection instead of silently overwriting the user's data.
      await rename(this.disk.path, `${this.disk.path}.corrupt-${Date.now()}`);
      return null;
    }
  }

  save(state: AppState): Promise<void> {
    this.latest = state;
    if (this.batch) return this.batch;
    this.batch = this.pending.then(async () => {
      await delay(this.delayMs);
      // Saves arriving during I/O form the next batch and wait for this write to finish.
      this.batch = null;
      await this.disk.write(JSON.stringify(this.latest));
    });
    this.pending = this.batch.catch(() => {});
    return this.batch;
  }
}
