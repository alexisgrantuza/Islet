import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { isValidDue } from '@islet/core';
import type { Agent, CompletionMatch, Effort, ExtractedTask, ExtractionInput, ExtractionResult, MatchInput, MatchResult, Priority } from '@islet/core';
import { extractionPrompt, EXTRACTION_SYSTEM, MATCHING_SYSTEM, matchingPrompt } from './prompts';

const ExtractionSchema = z.object({
  summary: z.string().describe('One friendly sentence under 110 characters about what was found.'),
  tasks: z.array(
    z.object({
      title: z.string(),
      details: z.string().nullable(),
      due: z.string().nullable().describe('YYYY-MM-DD or YYYY-MM-DDTHH:mm in the user time zone, or null.'),
      // The SDK's schema transform turns enums into hints, so these are read leniently below.
      effort: z.string().describe('Exactly one of "S", "M" or "L".'),
      priority: z.string().describe('Exactly one of "low", "normal" or "high".'),
      links: z.array(z.string()),
      duplicate_of: z.string().nullable().describe('Id of the open task this repeats, or null.'),
    }),
  ),
});

const MatchSchema = z.object({
  matches: z.array(
    z.object({
      task_id: z.string(),
      event_id: z.string(),
      confidence: z.number().describe('0 to 1'),
      rationale: z.string(),
    }),
  ),
});

type Thinking = 'low' | 'medium';

export function normalizeEffort(raw: string): Effort {
  const v = raw.trim().toLowerCase();
  if (v === 's' || v.startsWith('small') || v.startsWith('quick') || v.startsWith('low')) return 'S';
  if (v === 'l' || v.startsWith('large') || v.startsWith('big') || v.startsWith('high')) return 'L';
  return 'M';
}

export function normalizePriority(raw: string): Priority {
  const v = raw.trim().toLowerCase();
  if (v.startsWith('high') || v.startsWith('urgent') || v.startsWith('critical')) return 'high';
  if (v.startsWith('low')) return 'low';
  return 'normal';
}

const MAX_TOKENS = 16_000;
const MAX_TASKS = 50;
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
    const openIds = new Set(input.openTasks.map((t) => t.id));
    const tasks: ExtractedTask[] = [];
    for (const raw of out.tasks.slice(0, MAX_TASKS)) {
      const title = raw.title.replace(/\s+/g, ' ').trim();
      if (!title) continue;
      const due = raw.due && isValidDue(raw.due) ? raw.due : undefined;
      const details = raw.details?.trim();
      tasks.push({
        title,
        ...(details ? { details } : {}),
        ...(due ? { due } : {}),
        effort: normalizeEffort(raw.effort),
        priority: normalizePriority(raw.priority),
        links: raw.links.filter((l) => l.length > 0 && l.length <= 500).slice(0, 5),
        ...(raw.duplicate_of && openIds.has(raw.duplicate_of) ? { duplicateOf: raw.duplicate_of } : {}),
      });
    }
    const summary = out.summary.replace(/\s+/g, ' ').trim();
    return { tasks, ...(summary ? { summary: summary.slice(0, 160) } : {}), agent: 'claude' };
  }

  async matchCompletions(input: MatchInput): Promise<MatchResult> {
    const out = await this.ask(MatchSchema, MATCHING_SYSTEM, matchingPrompt(input), 'low');
    const taskIds = new Set(input.openTasks.map((t) => t.id));
    const eventIds = new Set(input.events.map((e) => e.id));
    const matches: CompletionMatch[] = out.matches
      .filter((m) => taskIds.has(m.task_id) && eventIds.has(m.event_id) && Number.isFinite(m.confidence))
      .map((m) => ({
        taskId: m.task_id,
        eventId: m.event_id,
        confidence: Math.min(1, Math.max(0, m.confidence)),
        rationale: m.rationale.replace(/\s+/g, ' ').trim().slice(0, 160),
      }));
    return { matches, agent: 'claude' };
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
