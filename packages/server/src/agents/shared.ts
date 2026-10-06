import { z } from 'zod';
import { isValidDue } from '@islet/core';
import type { AgentName, CompletionMatch, Effort, ExtractedTask, ExtractionInput, ExtractionResult, MatchInput, MatchResult, Priority } from '@islet/core';

/** The shapes every model is asked to produce. Claude gets them as a strict schema; other models get them in the prompt. */
export const ExtractionSchema = z.object({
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

export const MatchSchema = z.object({
  matches: z.array(
    z.object({
      task_id: z.string(),
      event_id: z.string(),
      confidence: z.number().describe('0 to 1'),
      rationale: z.string(),
    }),
  ),
});

/** What smaller or local models actually return: fields missing, null, or the wrong type. Read what can be read. */
export const LenientExtraction = z.object({
  summary: z.string().nullish(),
  tasks: z
    .array(
      z.object({
        title: z.string(),
        details: z.string().nullish(),
        due: z.string().nullish(),
        effort: z.string().nullish(),
        priority: z.string().nullish(),
        links: z.array(z.string()).nullish(),
        duplicate_of: z.string().nullish(),
      }),
    )
    .default([]),
});

export const LenientMatches = z.object({
  matches: z
    .array(
      z.object({
        task_id: z.string(),
        event_id: z.string(),
        confidence: z.coerce.number(),
        rationale: z.string().nullish(),
      }),
    )
    .default([]),
});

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

const MAX_TASKS = 50;

type RawExtraction = { summary?: string | null; tasks: Array<z.infer<typeof LenientExtraction>['tasks'][number]> };
type RawMatches = { matches: Array<z.infer<typeof LenientMatches>['matches'][number]> };

/** Model output is never trusted: unknown ids are dropped, dates validated, text trimmed and clamped. */
export function finishExtraction(out: RawExtraction, input: ExtractionInput, agent: AgentName): ExtractionResult {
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
      effort: normalizeEffort(raw.effort ?? 'M'),
      priority: normalizePriority(raw.priority ?? 'normal'),
      links: (raw.links ?? []).filter((l) => l.length > 0 && l.length <= 500).slice(0, 5),
      ...(raw.duplicate_of && openIds.has(raw.duplicate_of) ? { duplicateOf: raw.duplicate_of } : {}),
    });
  }
  const summary = (out.summary ?? '').replace(/\s+/g, ' ').trim();
  return { tasks, ...(summary ? { summary: summary.slice(0, 160) } : {}), agent };
}

export function finishMatches(out: RawMatches, input: MatchInput, agent: AgentName): MatchResult {
  const taskIds = new Set(input.openTasks.map((t) => t.id));
  const eventIds = new Set(input.events.map((e) => e.id));
  const matches: CompletionMatch[] = out.matches
    .filter((m) => taskIds.has(m.task_id) && eventIds.has(m.event_id) && Number.isFinite(m.confidence))
    .map((m) => ({
      taskId: m.task_id,
      eventId: m.event_id,
      confidence: Math.min(1, Math.max(0, m.confidence)),
      rationale: (m.rationale ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
    }));
  return { matches, agent };
}
