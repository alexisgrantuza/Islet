import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createInitialState } from '@islet/core';
import type { AppState } from '@islet/core';
import { ConfigError, ConfigStore, DEFAULT_MODEL, normalizeIcalUrl } from '../src/config';
import { FileStorage } from '../src/store';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'islet-test-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('ConfigStore', () => {
  const KEY = 'sk-ant-test-key-1234567890';

  it('starts unconfigured with the default model', async () => {
    const config = new ConfigStore(dir, {});
    await config.load();
    expect(config.status()).toEqual({
      anthropic: { configured: false, source: null, model: DEFAULT_MODEL },
      github: { configured: false, source: null },
      calendar: { configured: false, source: null },
      dataDir: dir,
    });
  });

  it('prefers values saved in the app over environment variables, and falls back when they are removed', async () => {
    const config = new ConfigStore(dir, { ANTHROPIC_API_KEY: 'env-key-0000000000000', ISLET_MODEL: 'claude-haiku-4-5' });
    await config.load();
    expect(config.anthropicApiKey()).toBe('env-key-0000000000000');
    expect(config.status().anthropic).toMatchObject({ source: 'env', model: 'claude-haiku-4-5' });

    await config.update({ anthropicApiKey: KEY, model: 'claude-sonnet-5-5' });
    expect(config.anthropicApiKey()).toBe(KEY);
    expect(config.status().anthropic).toMatchObject({ source: 'file', model: 'claude-sonnet-5-5' });

    await config.update({ anthropicApiKey: null, model: null });
    expect(config.anthropicApiKey()).toBe('env-key-0000000000000');
    expect(config.model()).toBe('claude-haiku-4-5');
  });

  it('writes a private file and reads it back in a new process', async () => {
    const config = new ConfigStore(dir, {});
    await config.update({ githubToken: 'ghp_abcdefghijklmnop', icalUrl: 'webcal://calendar.example.com/secret.ics' });
    const mode = (await stat(config.file)).mode & 0o777;
    expect(mode).toBe(0o600);

    const again = new ConfigStore(dir, {});
    await again.load();
    expect(again.githubToken()).toBe('ghp_abcdefghijklmnop');
    expect(again.icalUrl()).toBe('https://calendar.example.com/secret.ics');
  });

  it('never exposes a secret through the status object', async () => {
    const config = new ConfigStore(dir, {});
    await config.update({ anthropicApiKey: KEY, githubToken: 'ghp_abcdefghijklmnop', icalUrl: 'https://calendar.example.com/private-token.ics' });
    const json = JSON.stringify(config.status({ githubLogin: 'octocat' }));
    for (const secret of [KEY, 'ghp_abcdefghijklmnop', 'private-token']) expect(json).not.toContain(secret);
    expect(json).toContain('octocat');
  });

  it('rejects values that cannot be right', async () => {
    const config = new ConfigStore(dir, {});
    await expect(config.update({ anthropicApiKey: 'short' })).rejects.toThrow(ConfigError);
    await expect(config.update({ githubToken: 'has spaces in it' })).rejects.toThrow(ConfigError);
    await expect(config.update({ model: 'gpt-4' })).rejects.toThrow(ConfigError);
    await expect(config.update({ icalUrl: 'http://insecure.example.com/a.ics' })).rejects.toThrow(/https/);
    await expect(config.update({ icalUrl: 'file:///etc/passwd' })).rejects.toThrow(ConfigError);
    expect(config.status().anthropic.configured).toBe(false);
  });

  it('survives a damaged config file', async () => {
    await writeFile(join(dir, 'config.json'), '{ not json');
    const config = new ConfigStore(dir, {});
    await expect(config.load()).resolves.toBeUndefined();
    expect(config.githubToken()).toBeUndefined();
  });
});

describe('normalizeIcalUrl', () => {
  it('upgrades webcal and refuses anything but https', () => {
    expect(normalizeIcalUrl(' webcal://cal.example.com/x.ics ')).toBe('https://cal.example.com/x.ics');
    expect(() => normalizeIcalUrl('ftp://cal.example.com/x.ics')).toThrow(ConfigError);
    expect(() => normalizeIcalUrl('not a url')).toThrow(ConfigError);
  });
});

describe('FileStorage', () => {
  const state = (xp: number): AppState => ({ ...createInitialState('UTC'), progress: { xp, totalCompleted: 0, streak: { current: 0, best: 0, lastDay: null } } });

  it('round-trips state and starts empty when there is no file', async () => {
    const storage = new FileStorage(join(dir, 'state.json'), 1);
    expect(await storage.load()).toBeNull();
    await storage.save(state(42));
    expect((await storage.load())?.progress.xp).toBe(42);
  });

  it('coalesces a burst of saves into one write that holds the latest state', async () => {
    const storage = new FileStorage(join(dir, 'state.json'), 20);
    const writes = [storage.save(state(1)), storage.save(state(2)), storage.save(state(3))];
    await Promise.all(writes);
    expect(JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')).progress.xp).toBe(3);
  });

  it('keeps a damaged file aside instead of overwriting it', async () => {
    const file = join(dir, 'state.json');
    await writeFile(file, '{ truncated');
    const storage = new FileStorage(file, 1);
    expect(await storage.load()).toBeNull();
    const { readdir } = await import('node:fs/promises');
    expect((await readdir(dir)).some((f) => f.startsWith('state.json.corrupt-'))).toBe(true);
  });

  it('writes the state file privately', async () => {
    const file = join(dir, 'state.json');
    await new FileStorage(file, 1).save(state(1));
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });
});
