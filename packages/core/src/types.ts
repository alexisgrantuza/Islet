import type { FocusState } from './focus';

export type Effort = 'S' | 'M' | 'L';
export type Priority = 'low' | 'normal' | 'high';
export type TaskStatus = 'open' | 'done' | 'dismissed';
export type TaskOrigin = 'manual' | 'note';
export const TOUR_TASK = 'Take a tour of Islet';
export type CompletedBy = 'user' | 'integration';
/** `claude` is Anthropic's API; `llm` is any OpenAI-compatible endpoint, hosted or local. */
export type AgentName = 'claude' | 'llm' | 'offline';

export interface StreakState {
  current: number;
  best: number;
  /** Local day key (YYYY-MM-DD) of the most recent completion. */
  lastDay: string | null;
}

export interface TaskCompletion {
  at: string;
  by: CompletedBy;
  xp: number;
  eventId?: string;
  /** Snapshot taken before the completion so undo can restore the streak. */
  streakBefore: StreakState;
}

export interface Task {
  id: string;
  title: string;
  details?: string;
  status: TaskStatus;
  effort: Effort;
  priority: Priority;
  /** `YYYY-MM-DD` (end of that local day) or `YYYY-MM-DDTHH:mm` local wall time in settings.timezone. */
  due?: string;
  createdAt: string;
  origin: TaskOrigin;
  noteId?: string;
  links: string[];
  completion?: TaskCompletion;
  dueAlertedAt?: string;
  overdueAlertedAt?: string;
}

export interface Note {
  id: string;
  title: string;
  /** First few hundred characters; the full text is never stored. */
  preview: string;
  chars: number;
  createdAt: string;
  source: 'paste' | 'file';
  fileName?: string;
  taskIds: string[];
  /** Tasks the note mentioned that were already on the list, so were not added again. */
  duplicates?: number;
  summary?: string;
  agent: AgentName;
}

export type EventSource = 'github' | 'gcal' | 'demo';
export type EventKind = 'pr_merged' | 'issue_closed' | 'meeting_ended';

export interface ExternalEvent {
  /** Stable and globally unique; used for de-duplication across polls. */
  id: string;
  source: EventSource;
  kind: EventKind;
  title: string;
  at: string;
  url?: string;
  /** GitHub only: `owner/name`. */
  repo?: string;
  /** GitHub only: PR or issue number. */
  number?: number;
  description?: string;
  attendees?: number;
}

export type ProposalStatus = 'pending' | 'accepted' | 'rejected' | 'expired';

export interface CompletionProposal {
  id: string;
  taskId: string;
  event: ExternalEvent;
  confidence: number;
  rationale: string;
  createdAt: string;
  status: ProposalStatus;
}

export type Mood = 'idle' | 'thinking' | 'celebrating' | 'alert' | 'sleeping' | 'chatty';

export type NotificationKind =
  | 'focus-ended'
  | 'tasks-extracted'
  | 'task-completed'
  | 'completion-proposal'
  | 'deadline'
  | 'overdue'
  | 'streak-risk'
  | 'digest'
  | 'degraded'
  | 'info';

export type ActionId = 'accept' | 'reject' | 'undo' | 'complete' | 'open' | 'dismiss' | 'break' | 'again' | 'finish';

export interface NotificationAction {
  id: ActionId;
  label: string;
  intent: 'primary' | 'secondary';
}

export interface IslandNotification {
  id: string;
  kind: NotificationKind;
  mood: Mood;
  text: string;
  /** 0 info, 1 celebration, 2 needs attention, 3 critical. Higher preempts the queue. */
  priority: 0 | 1 | 2 | 3;
  actions: NotificationAction[];
  xp?: number;
  confetti?: boolean;
  /** How long the island stays expanded; 0 keeps it open until the user acts. */
  ttlMs: number;
  createdAt: string;
  /** A newer notification with the same key replaces a queued one. */
  dedupeKey?: string;
  ref?: { taskId?: string; proposalId?: string; noteId?: string; sessionId?: string };
}

export interface ActivityItem {
  id: string;
  at: string;
  kind: NotificationKind | 'note' | 'task';
  text: string;
  detail?: string;
}

/** How the mascot leaves and re-enters the island. `random` picks a different return each time; `simple` only springs. */
export const MOTION_STYLES = ['random', 'suck', 'slash', 'punch', 'simple'] as const;
export type MotionStyle = (typeof MOTION_STYLES)[number];

/** What the island does when nothing has happened for a while. */
export const IDLE_BEHAVIORS = ['stay', 'shrink', 'hide'] as const;
export type IdleBehavior = (typeof IDLE_BEHAVIORS)[number];

export interface Settings {
  timezone: string;
  professionalMode: boolean;
  motion: MotionStyle;
  /** Small islets play around the island and chat while a note is being read. */
  islets: boolean;
  /** Play a short built-in chime with each message. */
  sound: boolean;
  /** 0 to 1. */
  soundVolume: number;
  /** Also show important messages as desktop notifications when the island is not open. */
  banners: boolean;
  idle: IdleBehavior;
  /** Seconds of quiet before the island dozes off (and, when hiding, slides away a few seconds later). */
  idleSeconds: number;
  focusMode: boolean;
  /** Local hour (0-23) after which a streak-at-risk reminder may fire; -1 disables it. */
  streakReminderHour: number;
  /** Confidence at or above which a detected completion is applied without asking. */
  autoCompleteAt: number;
  /** Confidence at or above which the agent asks the user to confirm. */
  askAt: number;
}

export interface Progress {
  xp: number;
  streak: StreakState;
  totalCompleted: number;
}

export interface IntegrationStatus {
  configured: boolean;
  lastPollAt?: string;
  lastError?: string;
}

export interface AppState {
  version: 1;
  focus: FocusState;
  welcome: { name: string; status: 'new' | 'skipped' | 'completed' };
  tasks: Task[];
  notes: Note[];
  proposals: CompletionProposal[];
  activity: ActivityItem[];
  processedEventIds: string[];
  progress: Progress;
  settings: Settings;
  integrations: Record<string, IntegrationStatus>;
  alerts: { streakRiskDay?: string; degradedAt?: string };
}

export type MascotStage = 1 | 2 | 3 | 4;

export interface LevelProgress {
  level: number;
  /** XP earned within the current level. */
  into: number;
  /** XP needed to span the current level. */
  span: number;
  fraction: number;
}

export interface Derived {
  today: string;
  level: number;
  levelProgress: LevelProgress;
  stage: MascotStage;
  streakDays: number;
  streakAtRisk: boolean;
}

export interface Runtime {
  /** The latest write failed. Changes are still in memory. */
  saveFailed?: boolean;
  agentBusy: boolean;
  agentLabel?: string;
  agentMode: AgentName;
  heldCount: number;
}

export interface Snapshot {
  /** Increases with every change so clients can discard out-of-order snapshots. */
  rev: number;
  state: AppState;
  runtime: Runtime;
  derived: Derived;
}

export type EngineEvent =
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'notification'; notification: IslandNotification };

export type ConfigSource = 'env' | 'file' | null;

/** What the settings screen may know about connections; secrets themselves never leave the service. */
export type LlmProvider = 'anthropic' | 'openai-compatible';

export interface ConfigStatus {
  /** Which connection reads notes. The other one is kept so switching back needs no re-entry. */
  provider: LlmProvider;
  anthropic: { configured: boolean; source: ConfigSource; model: string; lastError?: string };
  /** Any OpenAI-compatible server: OpenAI, OpenRouter, Groq, Ollama, LM Studio, vLLM and others. */
  llm: { configured: boolean; source: ConfigSource; baseUrl?: string; model?: string; hasKey: boolean; lastError?: string };
  github: { configured: boolean; source: ConfigSource; login?: string; lastError?: string };
  calendar: { configured: boolean; source: ConfigSource; lastError?: string };
  dataDir: string;
}

/** A string sets a value; null removes the stored one. */
export interface ConfigPatch {
  provider?: LlmProvider;
  llmBaseUrl?: string | null;
  llmApiKey?: string | null;
  llmModel?: string | null;
  anthropicApiKey?: string | null;
  githubToken?: string | null;
  icalUrl?: string | null;
  model?: string | null;
}
