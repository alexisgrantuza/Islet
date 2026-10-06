import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import type { Agent, ExtractionInput, ExtractionResult, MatchInput, MatchResult } from '@islet/core';
import { extractionPrompt, EXTRACTION_SYSTEM, MATCHING_SYSTEM, matchingPrompt } from './prompts';
import { ExtractionSchema, MatchSchema, finishExtraction, finishMatches, normalizeEffort, normalizePriority } from './shared';

type Thinking = 'low' | 'medium';

export { normalizeEffort, normalizePriority };

const MAX_TOKENS = 16_000;
const SUPPORTS_EFFORT = /^claude-(opus-5|opus-5-5|sonnet-5|sonnet-5-5|fable-5|fable-5-1)$/;
const SUPPORTS_FALLBACKS = /^claude-(opus-5|opus-5-5|sonnet-5-5|fable-5-1)$/;

export class ClaudeRefusalError extends Error {
  constructor(category: string | null | undefined) {
    super(`Claude declined to process this${category ? ` (${category})` : ''}.`);
    this.name = 'ClaudeRefusalError';
  }
}

/** Turns an SDK error into something a person can act on. */
export function explainClaudeError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return 'Claude rejected the API key.';
  if (error instanceof Anthropic.PermissionDeniedError) return 'This API key is not allowed to use that model.';
  if (error instanceof Anthropic.RateLimitError) return 'Claude is rate limiting requests right now.';
  if (error instanceof Anthropic.BadRequestError) return `Claude rejected the request: ${error.message}`;
  if (error instanceof Anthropic.APIConnectionError) return 'Could not reach Claude (network problem).';
  if (error instanceof Anthropic.APIError) return `Claude returned an error (${error.status ?? 'unknown'}).`;
  return error instanceof Error ? error.message : String(error);
}

export interface ClaudeAgentOptions {
  apiKey: string;
  model: string;
  /** Injected in tests; defaults to a real client. */
  client?: Anthropic;
}

/**
 * Reads notes and judges completions with Claude. Each step is one structured-output call rather
 * than an open-ended tool loop: the answers are small, fixed-shape decisions, and a single request
 * keeps latency and cost predictable for something that runs in the background all day.
 */
export class ClaudeAgent implements Agent {
  readonly name = 'claude' as const;
  private readonly client: Anthropic;
  private readonly model: string;

  constructor(options: ClaudeAgentOptions) {
    this.model = options.model;
    this.client = options.client ?? new Anthropic({ apiKey: options.apiKey, timeout: 120_000, maxRetries: 2 });
  }

  async extractTasks(input: ExtractionInput): Promise<ExtractionResult> {
    const out = await this.ask(ExtractionSchema, EXTRACTION_SYSTEM, extractionPrompt(input), 'medium');
    return finishExtraction(out, input, 'claude');
  }

  async matchCompletions(input: MatchInput): Promise<MatchResult> {
    const out = await this.ask(MatchSchema, MATCHING_SYSTEM, matchingPrompt(input), 'low');
    return finishMatches(out, input, 'claude');
  }

  /** A tiny request used by the Settings "Test connection" button. */
  async test(): Promise<{ ms: number; reply: string }> {
    const started = Date.now();
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 1024,
      messages: [{ role: 'user', content: 'Reply with the single word OK.' }],
    });
    const reply = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
    return { ms: Date.now() - started, reply: reply.slice(0, 40) };
  }

  private async ask<S extends z.ZodType>(schema: S, system: string, user: string, effort: Thinking): Promise<z.infer<S>> {
    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: MAX_TOKENS,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: {
        format: zodOutputFormat(schema),
        ...(SUPPORTS_EFFORT.test(this.model) ? { effort } : {}),
      },
      // A safety classifier may decline a request; this re-runs it on Anthropic's fallback model server-side.
      ...(SUPPORTS_FALLBACKS.test(this.model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    });
    if (response.stop_reason === 'refusal') throw new ClaudeRefusalError(response.stop_details?.category);
    if (response.stop_reason === 'max_tokens') throw new Error('Claude ran out of room before finishing its answer.');
    if (response.parsed_output == null) throw new Error('Claude returned an answer that could not be read.');
    return response.parsed_output as z.infer<S>;
  }
}
