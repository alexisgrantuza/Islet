import type { AgentName, Effort, ExternalEvent, Priority, Task } from '../types';

export interface ExtractionInput {
  title: string;
  text: string;
  openTasks: Array<{ id: string; title: string }>;
  now: Date;
  timezone: string;
}

export interface ExtractedTask {
  title: string;
  details?: string;
  due?: string;
  effort: Effort;
  priority: Priority;
  links: string[];
  /** Id of an existing open task this one repeats; such tasks are skipped. */
  duplicateOf?: string;
}

export interface ExtractionResult {
  /** One short sentence for the speech bubble, when the agent wrote one. */
  summary?: string;
  tasks: ExtractedTask[];
  agent: AgentName;
}

export type MatchableTask = Pick<Task, 'id' | 'title' | 'details' | 'links' | 'due'>;

export interface MatchInput {
  events: ExternalEvent[];
  openTasks: MatchableTask[];
  now: Date;
  timezone: string;
}

export interface CompletionMatch {
  taskId: string;
  eventId: string;
  /** 0 to 1. */
  confidence: number;
  rationale: string;
}

export interface MatchResult {
  matches: CompletionMatch[];
  agent: AgentName;
}

export interface Agent {
  readonly name: AgentName;
  extractTasks(input: ExtractionInput): Promise<ExtractionResult>;
  matchCompletions(input: MatchInput): Promise<MatchResult>;
}

export const MAX_NOTE_CHARS = 100_000;
