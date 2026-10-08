import type { z } from 'zod';
import type { Agent, ExtractionInput, ExtractionResult, MatchInput, MatchResult } from '@islet/core';
import { extractionPrompt, EXTRACTION_SYSTEM, MATCHING_SYSTEM, matchingPrompt } from './prompts';
import { LenientExtraction, LenientMatches, finishExtraction, finishMatches } from './shared';

const EXTRACTION_FORMAT = `

Reply with ONLY one JSON object, no prose and no code fences, shaped exactly like this:
{"summary": "one friendly sentence", "tasks": [{"title": "Send the signed contract to Dana", "details": null, "due": "2026-10-09", "effort": "M", "priority": "high", "links": [], "duplicate_of": null}]}
effort is "S", "M" or "L". priority is "low", "normal" or "high". due is null or YYYY-MM-DD or YYYY-MM-DDTHH:mm. If there are no tasks, use an empty "tasks" list.`;

const MATCHING_FORMAT = `

Reply with ONLY one JSON object, no prose and no code fences, shaped exactly like this:
{"matches": [{"task_id": "task_1", "event_id": "evt_1", "confidence": 0.9, "rationale": "one short sentence"}]}
If nothing matches, use an empty "matches" list.`;

/** A non-2xx answer from the server, kept so the failure can be explained in plain words. */
export class LlmHttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`HTTP ${status}`);
    this.name = 'LlmHttpError';
  }
}

export class LlmFormatError extends Error {
  constructor() {
    super('The model did not answer with JSON that Islet could read.');
    this.name = 'LlmFormatError';
  }
}

/** The reply was cut off by the server's limit before the model had finished, which a thinking model can do while it is still reasoning. */
export class LlmTruncatedError extends Error {
  constructor() {
    super('The model ran out of room before it finished answering. A thinking model can use its whole allowance on reasoning; a model that answers directly, or a larger limit, avoids this.');
    this.name = 'LlmTruncatedError';
  }
}

/** Turns a failure into something a person can act on, including the common local-server mistakes. */
export function explainLlmError(error: unknown, baseUrl: string): string {
  if (error instanceof LlmHttpError) {
    if (error.status === 401 || error.status === 403) return 'The server rejected the API key.';
    if (error.status === 404) return 'The server answered, but not at that address or model name. Check the base URL and the model name.';
    if (error.status === 429) return 'The server is rate limiting requests right now.';
    if (error.status === 400 || error.status === 422) return `The server rejected the request${detail(error.body)}.`;
    return `The server returned an error (${error.status})${detail(error.body)}.`;
  }
  if (error instanceof LlmFormatError || error instanceof LlmTruncatedError) return error.message;
  const e = error as { name?: string; cause?: { code?: string }; message?: string };
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'The model took too long to answer. A local model may still be loading.';
  const code = e?.cause?.code;
  let host = baseUrl;
  try {
    host = new URL(baseUrl).host;
  } catch {
    /* keep the raw value */
  }
  if (code === 'ECONNREFUSED') return `Nothing is listening at ${host}. Is the server running?`;
  if (code === 'ENOTFOUND') return `Could not find ${host}. Check the base URL.`;
  if (code) return `Could not connect to ${host} (${code}).`;
  return error instanceof Error ? error.message : String(error);
}

function detail(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string };
    const message = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message;
    if (message) return `: ${message.replace(/\s+/g, ' ').slice(0, 160)}`;
  } catch {
    /* not JSON */
  }
  return '';
}

/** Pulls the first JSON object out of a model reply, tolerating reasoning blocks, code fences and chatter around it. */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned)?.[1]?.trim();
  for (const candidate of [cleaned, fenced]) {
    if (!candidate) continue;
    try {
      return JSON.parse(candidate);
    } catch {
      /* try the next shape */
    }
  }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      /* fall through */
    }
  }
  throw new LlmFormatError();
}

export function normalizeBaseUrl(raw: string): string {
  const url = new URL(raw.trim());
  return url.toString().replace(/\/+$/, '');
}

export interface LlmAgentOptions {
  baseUrl: string;
  /** Local servers usually need none. */
  apiKey?: string;
  model: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** What a thinking model is given to reason and answer in once a smaller default has cut it off. */
const ROOMY_MAX_TOKENS = 16_384;

interface Reply {
  content: string;
  /** The server stopped the reply because of its length limit, not because the model was finished. */
  truncated: boolean;
}

/**
 * Reads notes and judges completions with any OpenAI-compatible chat endpoint: OpenAI, OpenRouter, Groq, Together,
 * Ollama, LM Studio, vLLM, llama.cpp and so on. Local models are the reason for the care taken over the reply: it may be
 * wrapped in prose or code fences, preceded by reasoning, or have fields missing, so it is read leniently and validated.
 *
 * Only the model, the messages and (when the server allows it) JSON mode are sent. Sampling settings are left alone on
 * purpose: some models pin them and refuse any other value.
 */
export class LlmAgent implements Agent {
  readonly name = 'llm' as const;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  /** Servers that reject `response_format` are remembered so later calls skip the failed attempt. */
  private jsonMode = true;
  /** Set once a reply has been cut off, so the following calls ask for room straight away. */
  private maxTokens: number | undefined;

  constructor(private readonly options: LlmAgentOptions) {
    this.fetchFn = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 180_000;
  }

  async extractTasks(input: ExtractionInput): Promise<ExtractionResult> {
    const out = await this.ask(LenientExtraction, EXTRACTION_SYSTEM + EXTRACTION_FORMAT, extractionPrompt(input));
    return finishExtraction(out, input, 'llm');
  }

  async matchCompletions(input: MatchInput): Promise<MatchResult> {
    const out = await this.ask(LenientMatches, MATCHING_SYSTEM + MATCHING_FORMAT, matchingPrompt(input));
    return finishMatches(out, input, 'llm');
  }

  /** A tiny request used by the Settings "Test connection" button. */
  async test(): Promise<{ ms: number; reply: string }> {
    const started = Date.now();
    const { content } = await this.chat([{ role: 'user', content: 'Reply with the single word OK.' }], false);
    return { ms: Date.now() - started, reply: content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim().slice(0, 40) };
  }

  private async ask<S extends z.ZodType>(schema: S, system: string, user: string): Promise<z.infer<S>> {
    const messages = [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ];
    const read = (reply: Reply): z.infer<S> | undefined => {
      try {
        const parsed = schema.safeParse(extractJson(reply.content));
        return parsed.success ? parsed.data : undefined;
      } catch {
        return undefined;
      }
    };
    let reply = await this.chat(messages, true);
    let data = read(reply);
    if (data === undefined && reply.truncated && this.maxTokens === undefined) {
      // A thinking model can spend a small default allowance on reasoning and be stopped before it answers. Ask again with
      // room to do both, and remember it for next time.
      this.maxTokens = ROOMY_MAX_TOKENS;
      reply = await this.chat(messages, true);
      data = read(reply);
    }
    if (data === undefined) throw reply.truncated ? new LlmTruncatedError() : new LlmFormatError();
    return data;
  }

  private async chat(messages: Array<{ role: string; content: string }>, wantJson: boolean): Promise<Reply> {
    const send = async (json: boolean): Promise<Reply> => {
      const response = await this.fetchFn(`${this.options.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(this.options.apiKey ? { authorization: `Bearer ${this.options.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: this.options.model,
          messages,
          stream: false,
          ...(json ? { response_format: { type: 'json_object' } } : {}),
          ...(this.maxTokens !== undefined ? { max_tokens: this.maxTokens } : {}),
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      const text = await response.text();
      if (!response.ok) throw new LlmHttpError(response.status, text);
      let body: { choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }> };
      try {
        body = JSON.parse(text);
      } catch {
        throw new LlmFormatError();
      }
      const choice = body.choices?.[0];
      const content = typeof choice?.message?.content === 'string' ? choice.message.content : '';
      const truncated = choice?.finish_reason === 'length';
      if (!content.trim() && !truncated) throw new LlmFormatError();
      return { content, truncated };
    };

    const json = wantJson && this.jsonMode;
    try {
      return await send(json);
    } catch (error) {
      // Some servers do not know `response_format`; ask again without it and remember.
      if (json && error instanceof LlmHttpError && (error.status === 400 || error.status === 422)) {
        this.jsonMode = false;
        return send(false);
      }
      throw error;
    }
  }
}
