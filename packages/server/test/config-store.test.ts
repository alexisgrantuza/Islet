import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createInitialState } from '@islet/core';
import type { AppState } from '@islet/core';
import { ConfigError, ConfigStore, DEFAULT_MODEL, normalizeIcalUrl, normalizeLlmBaseUrl } from '../src/config';
import { FileStorage } from '../src/store';
import { allowNativeStorageStartup, expectPrivateFiles } from './file-privacy';

allowNativeStorageStartup();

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
      provider: 'anthropic',
      llm: { configured: false, source: null, hasKey: false },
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

  it('writes a private file and reads it back in a fresh store', async () => {
    const config = new ConfigStore(dir, {});
    await config.update({ githubToken: 'ghp_abcdefghijklmnop', icalUrl: 'webcal://calendar.example.com/secret.ics' });
    await expectPrivateFiles(config.file);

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

  it('keeps a failed settings update out of memory and allows a retry', async () => {
    const dataDir = join(dir, 'blocked');
    await writeFile(dataDir, 'synthetic fixture');
    const config = new ConfigStore(dataDir, {});
    await expect(config.update({ anthropicApiKey: KEY })).rejects.toThrow();
    expect(config.anthropicApiKey()).toBeUndefined();

    await rm(dataDir);
    await mkdir(dataDir);
    await config.update({ anthropicApiKey: KEY });
    expect(config.anthropicApiKey()).toBe(KEY);
    await expectPrivateFiles(config.file);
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
    await expectPrivateFiles(file);
  });
});

describe('model connection settings', () => {
  it('accepts local and hosted addresses and tidies them', () => {
    expect(normalizeLlmBaseUrl(' http://localhost:11434/v1/ ')).toBe('http://localhost:11434/v1');
    expect(normalizeLlmBaseUrl('https://openrouter.ai/api/v1?x=1#y')).toBe('https://openrouter.ai/api/v1');
    expect(normalizeLlmBaseUrl('http://192.168.1.20:1234/v1')).toBe('http://192.168.1.20:1234/v1');
  });

  it('refuses addresses that are not plain http(s) or that carry credentials', () => {
    expect(() => normalizeLlmBaseUrl('localhost:11434')).toThrow(ConfigError);
    expect(() => normalizeLlmBaseUrl('file:///etc/passwd')).toThrow(/http/);
    expect(() => normalizeLlmBaseUrl('http://user:pw@host/v1')).toThrow(/own field/);
  });

  it('stores the connection, keeps both providers, and never reports the key', async () => {
    const config = new ConfigStore(dir, {});
    await config.load();
    await config.update({ provider: 'openai-compatible', llmBaseUrl: 'http://localhost:1234/v1', llmModel: 'qwen2.5:7b', llmApiKey: 'lm-studio-key' });
    expect(config.provider()).toBe('openai-compatible');
    expect(config.llm()).toEqual({ baseUrl: 'http://localhost:1234/v1', model: 'qwen2.5:7b', apiKey: 'lm-studio-key' });
    const status = config.status();
    expect(status.llm).toEqual({ configured: true, source: 'file', baseUrl: 'http://localhost:1234/v1', model: 'qwen2.5:7b', hasKey: true });
    expect(JSON.stringify(status)).not.toContain('lm-studio-key');
    await expectPrivateFiles(config.file);

    await config.update({ provider: 'anthropic' });
    expect(config.llm()?.model).toBe('qwen2.5:7b');
    await config.update({ llmApiKey: null });
    expect(config.llm()).toEqual({ baseUrl: 'http://localhost:1234/v1', model: 'qwen2.5:7b' });
    await expect(config.update({ llmModel: 'bad model name' })).rejects.toThrow(ConfigError);
  });

  it('can be set up entirely from the environment', async () => {
    const config = new ConfigStore(dir, { ISLET_LLM_BASE_URL: 'http://localhost:11434/v1', ISLET_LLM_MODEL: 'llama3.1' });
    await config.load();
    expect(config.provider()).toBe('openai-compatible');
    expect(config.status().llm).toMatchObject({ configured: true, source: 'env', model: 'llama3.1', hasKey: false });
  });
});
