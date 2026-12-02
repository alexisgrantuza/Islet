import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ConfigPatch, ConfigSource, ConfigStatus, LlmProvider } from '@islet/core';
import { PrivateFile } from './private-file';

export const DEFAULT_MODEL = 'claude-opus-5-5';

interface StoredConfig {
  provider?: LlmProvider;
  llmBaseUrl?: string;
  llmApiKey?: string;
  llmModel?: string;
  anthropicApiKey?: string;
  githubToken?: string;
  icalUrl?: string;
  model?: string;
}

type Env = Record<string, string | undefined>;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const RULES = {
  anthropicApiKey: { pattern: /^\S{16,300}$/, message: 'That does not look like an Anthropic API key.' },
  githubToken: { pattern: /^\S{8,300}$/, message: 'That does not look like a GitHub access token.' },
  model: { pattern: /^claude-[a-z0-9.-]{3,60}$/, message: 'Model names look like claude-opus-5-5.' },
  llmApiKey: { pattern: /^\S{1,400}$/, message: 'That does not look like an API key.' },
  llmModel: { pattern: /^[A-Za-z0-9._:/@+-]{1,120}$/, message: 'Model names look like llama3.1:8b or gpt-4o-mini.' },
} as const;

/** The model server is called by this service, so only plain http(s) addresses without embedded credentials are accepted. */
export function normalizeLlmBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ConfigError('That is not a valid web address. Try http://localhost:11434/v1');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ConfigError('The address must start with http:// or https://.');
  if (url.username || url.password) throw new ConfigError('Put the API key in its own field, not in the address.');
  if (raw.length > 300) throw new ConfigError('That address is too long.');
  url.hash = '';
  url.search = '';
  return url.toString().replace(/\/+$/, '');
}

/** Calendar feeds are fetched by this service, so only plain https addresses are accepted. */
export function normalizeIcalUrl(raw: string): string {
  const value = raw.trim().replace(/^webcal:\/\//i, 'https://');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError('That is not a valid web address.');
  }
  if (url.protocol !== 'https:' || value.length > 2000) throw new ConfigError('The calendar address must start with https:// (or webcal://).');
  return url.toString();
}

/**
 * Connection secrets. Values saved in the app win over environment variables, and the file is only
 * readable by the current user. Nothing here is ever sent to the UI except whether a value is set.
 */
export class ConfigStore {
  private stored: StoredConfig = {};
  private readonly disk: PrivateFile;
  private pending: Promise<void> = Promise.resolve();

  constructor(
    readonly dir: string,
    private readonly env: Env = process.env,
    privateFile?: PrivateFile,
  ) {
    this.disk = privateFile ?? new PrivateFile(join(dir, 'config.json'));
  }

  get file(): string {
    return this.disk.path;
  }

  load(): Promise<void> {
    return this.enqueue(() => this.read());
  }

  private async read(): Promise<void> {
    await this.disk.prepare();
    try {
      const parsed: unknown = JSON.parse(await readFile(this.file, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        const p = parsed as Record<string, unknown>;
        const pick = (key: keyof StoredConfig) => (typeof p[key] === 'string' && p[key] ? (p[key] as string) : undefined);
        this.stored = {
          provider: p.provider === 'openai-compatible' || p.provider === 'anthropic' ? p.provider : undefined,
          llmBaseUrl: pick('llmBaseUrl'),
          llmApiKey: pick('llmApiKey'),
          llmModel: pick('llmModel'),
          anthropicApiKey: pick('anthropicApiKey'),
          githubToken: pick('githubToken'),
          icalUrl: pick('icalUrl'),
          model: pick('model'),
        };
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
  }

  anthropicApiKey(): string | undefined {
    return this.stored.anthropicApiKey ?? (this.env.ANTHROPIC_API_KEY || undefined);
  }

  /** The connection that reads notes. Saved choice first, then whichever the environment set up. */
  provider(): LlmProvider {
    if (this.stored.provider) return this.stored.provider;
    return this.env.ISLET_LLM_BASE_URL && !this.env.ANTHROPIC_API_KEY ? 'openai-compatible' : 'anthropic';
  }

  llm(): { baseUrl: string; apiKey?: string; model: string } | undefined {
    const baseUrl = this.stored.llmBaseUrl ?? (this.env.ISLET_LLM_BASE_URL || undefined);
    const model = this.stored.llmModel ?? (this.env.ISLET_LLM_MODEL || undefined);
    if (!baseUrl || !model) return undefined;
    const apiKey = this.stored.llmApiKey ?? (this.env.ISLET_LLM_API_KEY || undefined);
    return { baseUrl, model, ...(apiKey ? { apiKey } : {}) };
  }

  githubToken(): string | undefined {
    return this.stored.githubToken ?? (this.env.ISLET_GITHUB_TOKEN || undefined);
  }

  icalUrl(): string | undefined {
    return this.stored.icalUrl ?? (this.env.ISLET_ICAL_URL || undefined);
  }

  model(): string {
    return this.stored.model ?? (this.env.ISLET_MODEL || undefined) ?? DEFAULT_MODEL;
  }

  private source(key: keyof StoredConfig, envName: string): ConfigSource {
    if (this.stored[key]) return 'file';
    return this.env[envName] ? 'env' : null;
  }

  status(extra: { githubLogin?: string; errors?: { anthropic?: string; llm?: string; github?: string; calendar?: string } } = {}): ConfigStatus {
    const { errors = {} } = extra;
    const llm = this.llm();
    const llmBaseUrl = this.stored.llmBaseUrl ?? (this.env.ISLET_LLM_BASE_URL || undefined);
    const llmModel = this.stored.llmModel ?? (this.env.ISLET_LLM_MODEL || undefined);
    return {
      provider: this.provider(),
      llm: {
        configured: Boolean(llm),
        source: this.source('llmBaseUrl', 'ISLET_LLM_BASE_URL'),
        ...(llmBaseUrl ? { baseUrl: llmBaseUrl } : {}),
        ...(llmModel ? { model: llmModel } : {}),
        hasKey: Boolean(this.stored.llmApiKey ?? this.env.ISLET_LLM_API_KEY),
        ...(errors.llm ? { lastError: errors.llm } : {}),
      },
      anthropic: {
        configured: Boolean(this.anthropicApiKey()),
        source: this.source('anthropicApiKey', 'ANTHROPIC_API_KEY'),
        model: this.model(),
        ...(errors.anthropic ? { lastError: errors.anthropic } : {}),
      },
      github: {
        configured: Boolean(this.githubToken()),
        source: this.source('githubToken', 'ISLET_GITHUB_TOKEN'),
        ...(extra.githubLogin ? { login: extra.githubLogin } : {}),
        ...(errors.github ? { lastError: errors.github } : {}),
      },
      calendar: {
        configured: Boolean(this.icalUrl()),
        source: this.source('icalUrl', 'ISLET_ICAL_URL'),
        ...(errors.calendar ? { lastError: errors.calendar } : {}),
      },
      dataDir: this.dir,
    };
  }

  update(patch: ConfigPatch): Promise<void> {
    return this.enqueue(() => this.applyPatch(patch));
  }

  // A failed patch is reported to its caller. Later patches start from the last committed settings.
  private enqueue(operation: () => Promise<void>): Promise<void> {
    const result = this.pending.then(operation);
    this.pending = result.catch(() => {});
    return result;
  }

  private async applyPatch(patch: ConfigPatch): Promise<void> {
    const next: StoredConfig = { ...this.stored };
    const apply = (key: Exclude<keyof StoredConfig, 'provider'>, value: string | null | undefined, check: (v: string) => string) => {
      if (value === undefined) return;
      if (value === null || value.trim() === '') delete next[key];
      else next[key] = check(value.trim());
    };
    const validate = (rule: keyof typeof RULES) => (v: string) => {
      if (!RULES[rule].pattern.test(v)) throw new ConfigError(RULES[rule].message);
      return v;
    };
    if (patch.provider !== undefined) {
      if (patch.provider !== 'anthropic' && patch.provider !== 'openai-compatible') throw new ConfigError('Unknown provider.');
      next.provider = patch.provider;
    }
    apply('llmBaseUrl', patch.llmBaseUrl, normalizeLlmBaseUrl);
    apply('llmApiKey', patch.llmApiKey, validate('llmApiKey'));
    apply('llmModel', patch.llmModel, validate('llmModel'));
    apply('anthropicApiKey', patch.anthropicApiKey, validate('anthropicApiKey'));
    apply('githubToken', patch.githubToken, validate('githubToken'));
    apply('icalUrl', patch.icalUrl, normalizeIcalUrl);
    apply('model', patch.model, validate('model'));
    await this.disk.write(`${JSON.stringify(next, null, 2)}\n`);
    this.stored = next;
  }
}
