import { useState } from 'preact/hooks';
import type { LlmProvider } from '@islet/core';
import type { ConfigPatch, ConfigStatus, IsletClient } from '../../client';
import { SparkleIcon } from '../icons';

const CLAUDE_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 · most capable' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 · faster' },
  { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5 · fastest, cheapest' },
];

/** Starting points only. Any server that speaks the OpenAI chat API works, whether or not it is listed here. */
const PRESETS = [
  { id: 'ollama', label: 'Ollama · this computer', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1', key: false },
  { id: 'lmstudio', label: 'LM Studio · this computer', baseUrl: 'http://localhost:1234/v1', model: '', key: false },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', key: true },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', key: true },
  { id: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', key: true },
  { id: 'together', label: 'Together AI', baseUrl: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', key: true },
  { id: 'custom', label: 'Other server', baseUrl: '', model: '', key: false },
] as const;

function presetFor(baseUrl: string | undefined): string {
  if (!baseUrl) return 'ollama';
  return PRESETS.find((p) => p.baseUrl && p.baseUrl === baseUrl)?.id ?? 'custom';
}

interface Props {
  config: ConfigStatus;
  saving: boolean;
  save: (patch: ConfigPatch, clear?: 'anthropicApiKey' | 'llmApiKey') => Promise<void>;
  client: IsletClient;
  report: (error: unknown) => void;
  onChange: (next: ConfigStatus) => void;
}

export function AiConnection({ config, saving, save, client, report }: Props) {
  const provider = config.provider;
  const connected = provider === 'anthropic' ? config.anthropic.configured : config.llm.configured;
  const source = provider === 'anthropic' ? config.anthropic.source : config.llm.source;
  const [claudeKey, setClaudeKey] = useState('');
  const [preset, setPreset] = useState(() => presetFor(config.llm.baseUrl));
  const [baseUrl, setBaseUrl] = useState(config.llm.baseUrl ?? PRESETS[0].baseUrl);
  const [model, setModel] = useState(config.llm.model ?? PRESETS[0].model);
  const [llmKey, setLlmKey] = useState('');
  const [test, setTest] = useState<{ state: 'idle' | 'running' | 'done'; ok?: boolean; message?: string }>({ state: 'idle' });

  const choose = (next: LlmProvider) => {
    setTest({ state: 'idle' });
    void save({ provider: next });
  };

  const pickPreset = (id: string) => {
    setPreset(id);
    const p = PRESETS.find((x) => x.id === id);
    if (p && p.id !== 'custom') {
      setBaseUrl(p.baseUrl);
      setModel(p.model);
    }
  };

  const saveLlm = async () => {
    const patch: ConfigPatch = { provider: 'openai-compatible', llmBaseUrl: baseUrl.trim(), llmModel: model.trim() };
    if (llmKey.trim()) patch.llmApiKey = llmKey.trim();
    await save(patch, llmKey.trim() ? 'llmApiKey' : undefined);
    setLlmKey('');
  };

  const runTest = async () => {
    setTest({ state: 'running' });
    try {
      const result = await client.testConnection();
      setTest({ state: 'done', ok: result.ok, message: result.message });
    } catch (error) {
      setTest({ state: 'done', ok: false, message: error instanceof Error ? error.message : String(error) });
      report(error);
    }
  };

  const needsKey = PRESETS.find((p) => p.id === preset)?.key ?? false;
  const dirty = baseUrl.trim() !== (config.llm.baseUrl ?? '') || model.trim() !== (config.llm.model ?? '') || llmKey.trim() !== '';
  const lastError = provider === 'anthropic' ? config.anthropic.lastError : config.llm.lastError;

  return (
    <div class="connection">
      <div class="connection-head">
        <span class="connection-icon">
          <SparkleIcon size={14} />
        </span>
        <strong>AI model</strong>
        <span class={`status ${connected ? 'ok' : ''}`}>
          {connected ? `Connected${source === 'env' ? ' (environment)' : ''}` : 'Offline parser'}
        </span>
      </div>
      <p>Reads your notes and decides whether events mean a task is done. Without a model, a built-in parser does a simpler job.</p>

      <div class="segmented" role="radiogroup" aria-label="Model provider">
        {(
          [
            ['anthropic', 'Claude'],
            ['openai-compatible', 'Any model'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={provider === id} class="segment" disabled={saving} onClick={() => provider !== id && choose(id)}>
            {label}
          </button>
        ))}
      </div>

      {provider === 'anthropic' ? (
        <>
          <form
            class="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (claudeKey.trim()) void save({ anthropicApiKey: claudeKey.trim() }, 'anthropicApiKey').then(() => setClaudeKey(''));
            }}
          >
            <input
              type="password"
              value={claudeKey}
              onInput={(e) => setClaudeKey((e.target as HTMLInputElement).value)}
              placeholder={config.anthropic.configured ? 'Replace API key' : 'Anthropic API key'}
              autocomplete="off"
              spellcheck={false}
              aria-label="Anthropic API key"
            />
            <button type="submit" class="btn btn-primary" disabled={saving || !claudeKey.trim()}>
              Save
            </button>
            {config.anthropic.source === 'file' && (
              <button type="button" class="btn btn-ghost" disabled={saving} onClick={() => void save({ anthropicApiKey: null })}>
                Remove
              </button>
            )}
          </form>
          <label class="select-row">
            <span>Model</span>
            <select value={config.anthropic.model} onChange={(e) => void save({ model: (e.target as HTMLSelectElement).value })}>
              {CLAUDE_MODELS.some((m) => m.id === config.anthropic.model) ? null : <option value={config.anthropic.model}>{config.anthropic.model}</option>}
              {CLAUDE_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <small>Your key stays on this computer and is only sent to Anthropic.</small>
        </>
      ) : (
        <>
          <label class="select-row">
            <span>Server</span>
            <select value={preset} onChange={(e) => pickPreset((e.target as HTMLSelectElement).value)}>
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label class="field">
            <span>Base URL</span>
            <input type="text" value={baseUrl} onInput={(e) => setBaseUrl((e.target as HTMLInputElement).value)} placeholder="http://localhost:11434/v1" spellcheck={false} autocomplete="off" />
          </label>
          <label class="field">
            <span>Model name</span>
            <input type="text" value={model} onInput={(e) => setModel((e.target as HTMLInputElement).value)} placeholder="llama3.1:8b" spellcheck={false} autocomplete="off" />
          </label>
          <label class="field">
            <span>API key {needsKey ? '' : '(optional)'}</span>
            <input
              type="password"
              value={llmKey}
              onInput={(e) => setLlmKey((e.target as HTMLInputElement).value)}
              placeholder={config.llm.hasKey ? 'Saved. Type to replace' : needsKey ? 'Required by this service' : 'Not needed for most local servers'}
              autocomplete="off"
              spellcheck={false}
            />
          </label>
          <div class="inline-form">
            <button type="button" class="btn btn-primary" disabled={saving || !baseUrl.trim() || !model.trim() || (!dirty && config.provider === 'openai-compatible' && config.llm.configured)} onClick={() => void saveLlm()}>
              Save
            </button>
            {config.llm.source === 'file' && (
              <button type="button" class="btn btn-ghost" disabled={saving} onClick={() => void save({ llmBaseUrl: null, llmModel: null, llmApiKey: null })}>
                Remove
              </button>
            )}
          </div>
          <small>
            Works with anything that speaks the OpenAI chat API: Ollama, LM Studio, llama.cpp, vLLM, OpenRouter and more. For a local model, start the server, pull a model that follows instructions well (7B or larger), and use its name here.
          </small>
        </>
      )}

      <div class="test-row">
        <button type="button" class="btn btn-ghost" disabled={test.state === 'running' || saving || !connected} onClick={() => void runTest()}>
          {test.state === 'running' ? 'Testing…' : 'Test connection'}
        </button>
        {test.state === 'done' && (
          <span class={`test-result ${test.ok ? 'ok' : 'bad'}`} role="status">
            {test.message}
          </span>
        )}
      </div>
      {lastError && test.state !== 'done' && <small class="error-line">{lastError}</small>}
    </div>
  );
}
