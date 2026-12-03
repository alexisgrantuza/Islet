import { completionEvidence } from './agent/completion';
import { focusRemainingMs, focusToday, sessionXp, timedFocus } from './focus';
import type { FocusAction, FocusSession } from './focus';
import { quickTaskFromText } from './agent/heuristic';
import { MAX_NOTE_CHARS } from './agent/types';
import type { Agent, ExtractedTask, ExtractionResult, MatchResult } from './agent/types';
import { eventLabel, sourceLabel } from './events';
import {
  activeStreak,
  advanceStreak,
  isStreakMilestone,
  levelForXp,
  levelProgress,
  mascotStage,
  STAGE_UNLOCKS,
  streakAtRisk,
  xpForCompletion,
} from './gamification';
import * as copy from './notifications';
import { IDLE_BEHAVIORS, MOTION_STYLES, TOUR_TASK } from './types';
import type { NotificationDraft, Voice } from './notifications';
import { createInitialState, hydrateState } from './storage';
import type { Storage } from './storage';
import {
  dayKey,
  dueHasTime,
  dueToEpoch,
  formatDue,
  isValidDue,
  isValidTimeZone,
  localParts,
} from './time';
import type {
  ActionId,
  ActivityItem,
  AppState,
  CompletedBy,
  CompletionProposal,
  Effort,
  EngineEvent,
  ExternalEvent,
  IntegrationStatus,
  IslandNotification,
  Note,
  Priority,
  Runtime,
  Settings,
  Snapshot,
  Task,
} from './types';

export class EngineError extends Error {
  constructor(
    readonly code: 'empty-note' | 'note-too-long' | 'not-found' | 'invalid',
    message: string,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

export interface EngineDeps {
  storage: Storage;
  agent: Agent;
  clock?: () => Date;
  rng?: () => number;
  timezone?: string;
  onError?: (error: unknown) => void;
}

export interface NoteInput {
  title?: string;
  text: string;
  source?: 'paste' | 'file';
  fileName?: string;
}

/** A short-lived review. Neither the full text nor pending candidates enter AppState. */
export interface NotePreview extends Omit<Note, 'createdAt' | 'taskIds'> {
  tasks: ExtractedTask[];
  duplicates: number;
}

export interface NoteSelection extends TaskPatch {
  /** Position in the original preview, independent of which other tasks were selected. */
  index: number;
  links?: string[];
}

export interface NewTaskInput {
  title: string;
  details?: string;
  due?: string;
  effort?: Effort;
  priority?: Priority;
  /** Read dates, effort and priority out of the title text ("Call Dana tomorrow 3pm"). */
  parse?: boolean;
}

export interface TaskPatch {
  title?: string;
  details?: string | null;
  due?: string | null;
  effort?: Effort;
  priority?: Priority;
}

export interface CompletionOptions {
  by?: CompletedBy;
  eventId?: string;
  eventLabel?: string;
  quiet?: boolean;
}

export interface CompletionResult {
  task: Task;
  xp: number;
  levelBefore: number;
  levelAfter: number;
}

const MAX_ACTIVITY = 200;
const MAX_NOTES = 200;
const MAX_NOTE_PREVIEWS = 20;
const MAX_FINISHED_TASKS = 300;
const MAX_PROCESSED_EVENTS = 1000;
const MAX_RECENT_NOTIFICATIONS = 60;
const MAX_TITLE = 200;
const DEADLINE_WINDOW_MS = 60 * 60_000;
const OVERDUE_GRACE_MS = 24 * 60 * 60_000;
const PROPOSAL_TTL_MS = 3 * 24 * 60 * 60_000;
const DEGRADED_REPEAT_MS = 30 * 60_000;
const BATCH_QUIET_AFTER = 2;

function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function deriveTitle(text: string, fileName?: string): string {
  if (fileName) return fileName.replace(/\.[^.]+$/, '').slice(0, 80);
  const first = text.split('\n').map((l) => l.replace(/^[#>*\s-]+/, '').replace(/^\[[ xX]\]\s+/, '').trim()).find(Boolean) ?? 'Untitled note';
  return first.length > 60 ? `${first.slice(0, 59).trimEnd()}…` : first;
}

function cleanTitle(title: string): string {
  const t = title.replace(/\s+/g, ' ').trim();
  if (!t) throw new EngineError('invalid', 'A task needs a title.');
  return t.length > MAX_TITLE ? `${t.slice(0, MAX_TITLE - 1).trimEnd()}…` : t;
}

export class Engine {
  private readonly notePreviews = new Map<string, NotePreview>();
  private state: AppState;
  private runtime: Runtime = { agentBusy: false, agentMode: 'offline', heldCount: 0 };
  private busy = 0;
  private heldCompleted = 0;
  private seq = 0;
  private rev = 0;
  private emittedDay = '';
  private readonly listeners = new Set<(event: EngineEvent) => void>();
  private readonly recent = new Map<string, IslandNotification>();
  private writes: Promise<void> = Promise.resolve();
  private readonly now: () => Date;
  private readonly rng: () => number;

  constructor(private readonly deps: EngineDeps) {
    this.now = deps.clock ?? (() => new Date());
    this.rng = deps.rng ?? Math.random;
    this.state = createInitialState(deps.timezone ?? detectTimezone());
    this.runtime.agentMode = deps.agent.name;
  }

  async init(): Promise<void> {
    const stored = await this.deps.storage.load();
    const tz = this.deps.timezone ?? detectTimezone();
    this.state = stored && stored.version === 1 ? hydrateState(stored, tz) : createInitialState(tz);
    // The computer's own time zone wins on every start, so a trip does not leave day boundaries in the old one.
    this.state.settings.timezone = isValidTimeZone(tz) ? tz : 'UTC';
    this.runtime.agentMode = this.deps.agent.name;
    this.emit();
  }

  subscribe(listener: (event: EngineEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  snapshot(): Snapshot {
    const { settings, progress } = this.state;
    const today = dayKey(this.now(), settings.timezone);
    const lp = levelProgress(progress.xp);
    return structuredClone({
      rev: this.rev,
      state: this.state,
      runtime: this.runtime,
      derived: {
        today,
        level: lp.level,
        levelProgress: lp,
        stage: mascotStage(lp.level),
        streakDays: activeStreak(progress.streak, today),
        streakAtRisk: streakAtRisk(progress.streak, today),
      },
    });
  }

  /** Wait for queued writes. A failed write leaves runtime.saveFailed set until recovery. */
  flush(): Promise<void> {
    return this.writes;
  }

  retrySave(): Promise<void> {
    if (this.runtime.saveFailed) this.enqueueSave();
    return this.flush();
  }

  finishWelcome(name: string, complete: boolean): void {
    const trimmed = name.trim() || 'Islet';
    if (trimmed.length > 24) throw new EngineError('invalid', 'Use up to 24 characters for the name.');
    const firstWin = complete && this.state.welcome.status !== 'completed';
    this.state.welcome = {
      name: trimmed,
      status: complete || this.state.welcome.status === 'completed' ? 'completed' : 'skipped',
    };
    if (firstWin) {
      const task = this.buildTask({ title: TOUR_TASK, priority: 'normal', effort: 'S', links: [] }, 'manual')!;
      this.state.tasks.push(task);
      this.completeTask(task.id);
    } else {
      this.commit();
    }
  }

  // ---- notes and tasks ----------------------------------------------------

  async addNote(input: NoteInput) {
    const preview = await this.previewNote(input);
    return this.confirmNote(preview.id, preview.tasks.map((_, index) => ({ index })));
  }

  async previewNote(input: NoteInput): Promise<NotePreview> {
    const text = input.text.replace(/\0/g, '').trim();
    if (!text) throw new EngineError('empty-note', 'The note is empty.');
    if (text.length > MAX_NOTE_CHARS) {
      throw new EngineError('note-too-long', `Notes are limited to ${MAX_NOTE_CHARS.toLocaleString('en-US')} characters. Split it into parts.`);
    }
    const title = (input.title?.trim() || deriveTitle(text, input.fileName)).slice(0, 80);
    const { timezone } = this.state.settings;

    this.beginWork(`Reading “${title}”`);
    let result: ExtractionResult;
    try {
      result = await this.deps.agent.extractTasks({
        title,
        text,
        openTasks: this.openTasks().map((t) => ({ id: t.id, title: t.title })),
        now: this.now(),
        timezone,
      });
    } catch (error) {
      this.endWork();
      this.notify(copy.info("I couldn't read that note. Try again in a moment.", 'alert'));
      throw error;
    }
    this.runtime.agentMode = result.agent;
    this.endWork();
    const open = this.openTasks();
    const openIds = new Set(open.map((t) => t.id));
    const seen = new Set(open.map((t) => t.title.toLowerCase()));
    const tasks: ExtractedTask[] = [];
    let duplicates = 0;
    for (const ex of result.tasks) {
      if (!ex.title.trim()) continue;
      const taskTitle = cleanTitle(ex.title);
      const key = taskTitle.toLowerCase();
      if ((ex.duplicateOf && openIds.has(ex.duplicateOf)) || seen.has(key)) {
        duplicates++;
        continue;
      }
      seen.add(key);
      tasks.push({ ...ex, title: taskTitle });
    }
    const preview: NotePreview = {
      id: this.id('note'),
      title,
      preview: text.slice(0, 400),
      chars: text.length,
      source: input.source ?? 'paste',
      ...(input.fileName ? { fileName: input.fileName } : {}),
      tasks,
      duplicates,
      ...(result.summary ? { summary: result.summary } : {}),
      agent: result.agent,
    };
    this.notePreviews.set(preview.id, preview);
    if (this.notePreviews.size > MAX_NOTE_PREVIEWS) this.notePreviews.delete(this.notePreviews.keys().next().value!);
    return structuredClone(preview);
  }

  cancelNote(id: string): void {
    this.notePreviews.delete(id);
  }

  confirmNote(id: string, selections: NoteSelection[]) {
    const preview = this.notePreviews.get(id);
    if (!preview) throw new EngineError('not-found', 'This review has ended. Cancel and extract the note again.');
    const { tasks, duplicates: skipped, summary, ...metadata } = preview;
    const { title } = metadata;
    const timezone = this.state.settings.timezone;
    const created: Task[] = [];
    const indices = new Set<number>();
    const seen = new Set(this.openTasks().map((t) => t.title.toLowerCase()));
    let duplicates = skipped;
    for (const edit of selections) {
      const original = tasks[edit.index];
      if (!Number.isInteger(edit.index) || !original || indices.has(edit.index)) {
        throw new EngineError('invalid', 'Choose each task only once from this review.');
      }
      indices.add(edit.index);
      const taskTitle = cleanTitle(edit.title ?? original.title);
      if (edit.due && !isValidDue(edit.due)) throw new EngineError('invalid', 'Enter a valid date and time.');
      const key = taskTitle.toLowerCase();
      if (seen.has(key)) {
        duplicates++;
        continue;
      }
      seen.add(key);
      const task = this.buildTask({
        title: taskTitle,
        details: edit.details === undefined ? original.details : edit.details ?? undefined,
        due: edit.due === undefined ? original.due : edit.due ?? undefined,
        priority: edit.priority ?? original.priority,
        effort: edit.effort ?? original.effort,
        links: edit.links ? [...edit.links] : original.links,
      }, 'note', id);
      if (task) created.push(task);
    }
    // Consume only after validating every selection. Retrying a failed edit is safe.
    this.notePreviews.delete(id);
    this.state.tasks.push(...created);
    const note: Note = {
      ...metadata,
      createdAt: this.iso(),
      taskIds: created.map((t) => t.id),
      ...(duplicates ? { duplicates } : {}),
      ...(summary && created.length === tasks.length && selections.every((s) => Object.keys(s).length === 1) ? { summary } : {}),
    };
    this.state.notes.unshift(note);
    this.state.notes.length = Math.min(this.state.notes.length, MAX_NOTES);

    const soonest = created
      .filter((t): t is Task & { due: string } => t.due !== undefined)
      .sort((a, b) => dueToEpoch(a.due, timezone) - dueToEpoch(b.due, timezone))[0];
    this.notify(
      copy.tasksExtracted(this.voice(), {
        noteTitle: title,
        count: created.length,
        duplicates,
        ...(soonest ? { soonest: { title: soonest.title, dueLabel: this.dueLabelInline(soonest.due) } } : {}),
        ...(note.summary ? { agentSummary: note.summary } : {}),
      }),
      { activity: { kind: 'note', text: `Read “${title}”: ${created.length} task${created.length === 1 ? '' : 's'} found`, ...(duplicates ? { detail: `${duplicates} duplicate${duplicates === 1 ? '' : 's'} skipped` } : {}) } },
    );
    this.commit();
    return { note, tasks: created };
  }

  addTask(input: NewTaskInput): Task {
    let extracted: ExtractedTask | undefined;
    if (input.parse) extracted = quickTaskFromText(input.title, this.now(), this.state.settings.timezone);
    const task = this.buildTask(
      {
        title: extracted?.title ?? input.title,
        ...((input.details ?? extracted?.details) ? { details: input.details ?? extracted?.details } : {}),
        ...((input.due ?? extracted?.due) ? { due: input.due ?? extracted?.due } : {}),
        effort: input.effort ?? extracted?.effort ?? 'M',
        priority: input.priority ?? extracted?.priority ?? 'normal',
        links: extracted?.links ?? [],
      },
      'manual',
    );
    if (!task) throw new EngineError('invalid', 'A task needs a title.');
    this.state.tasks.push(task);
    this.log('task', `Added “${task.title}”`);
    this.commit();
    return task;
  }

  updateTask(id: string, patch: TaskPatch): Task {
    const task = this.requireOpen(id);
    if (patch.due && !isValidDue(patch.due)) {
      throw new EngineError('invalid', 'Dates look like 2026-10-12 or 2026-10-12T15:00.');
    }
    if (patch.title !== undefined) task.title = cleanTitle(patch.title);
    if (patch.details !== undefined) {
      if (patch.details === null || !patch.details.trim()) delete task.details;
      else task.details = patch.details.trim();
    }
    if (patch.due !== undefined && patch.due !== task.due) {
      if (patch.due) task.due = patch.due;
      else delete task.due;
      delete task.dueAlertedAt;
      delete task.overdueAlertedAt;
    }
    if (patch.effort) task.effort = patch.effort;
    if (patch.priority) task.priority = patch.priority;
    this.commit();
    return task;
  }

  dismissTask(id: string): void {
    const task = this.requireOpen(id);
    task.status = 'dismissed';
    for (const p of this.state.proposals) {
      if (p.taskId === id && p.status === 'pending') p.status = 'expired';
    }
    this.log('task', `Dismissed “${task.title}”`);
    this.commit();
  }

  restoreTask(id: string): Task {
    const task = this.state.tasks.find((t) => t.id === id);
    if (!task) throw new EngineError('not-found', 'That task no longer exists.');
    if (task.status !== 'dismissed') throw new EngineError('invalid', 'Only dismissed tasks can be restored.');
    task.status = 'open';
    this.log('task', `Restored “${task.title}”`);
    this.commit();
    return task;
  }

  completeTask(id: string, options: CompletionOptions = {}): CompletionResult {
    const task = this.requireOpen(id);
    const result = this.applyCompletion(task, options);
    if (!options.quiet) this.notify(this.completionDraft(result, options));
    this.commit();
    return result;
  }

  /** Undoes a completion: gives the XP back and restores the streak when it was the latest one. */
  reopenTask(id: string): Task {
    const task = this.state.tasks.find((t) => t.id === id);
    if (!task) throw new EngineError('not-found', 'That task no longer exists.');
    if (task.status === 'open') return task;
    const completion = task.completion;
    if (task.status === 'done' && completion) {
      const progress = this.state.progress;
      progress.xp = Math.max(0, progress.xp - completion.xp);
      progress.totalCompleted = Math.max(0, progress.totalCompleted - 1);
      const isLatest = this.state.tasks.every((t) => t === task || !t.completion || t.completion.at <= completion.at);
      if (isLatest) progress.streak = completion.streakBefore;
    }
    task.status = 'open';
    delete task.completion;
    this.log('task', `Reopened “${task.title}”`);
    this.commit();
    return task;
  }

  // ---- integrations -------------------------------------------------------

  async ingestEvents(events: ExternalEvent[]): Promise<void> {
    const processed = new Set(this.state.processedEventIds);
    const fresh = [...new Map(events.map((e) => [e.id, e])).values()].filter((e) => !processed.has(e.id));
    if (fresh.length === 0) return;

    const markProcessed = () => {
      this.state.processedEventIds.push(...fresh.map((e) => e.id));
      this.state.processedEventIds = this.state.processedEventIds.slice(-MAX_PROCESSED_EVENTS);
    };

    const open = this.openTasks();
    if (open.length === 0) {
      markProcessed();
      this.commit();
      return;
    }

    this.beginWork(`Checking ${fresh.length} update${fresh.length === 1 ? '' : 's'}`);
    let result: MatchResult;
    try {
      result = await this.deps.agent.matchCompletions({
        events: fresh,
        openTasks: open.map(({ id, title, details, links, due }) => ({ id, title, links, ...(details ? { details } : {}), ...(due ? { due } : {}) })),
        now: this.now(),
        timezone: this.state.settings.timezone,
      });
    } catch (error) {
      this.endWork();
      this.deps.onError?.(error);
      return;
    }
    this.runtime.agentMode = result.agent;
    this.endWork();

    const { autoCompleteAt, askAt } = this.state.settings;
    const candidates = this.openTasks();
    const eventsById = new Map(fresh.map((e) => [e.id, e]));
    const usedTasks = new Set<string>();
    const usedEvents = new Set<string>();
    const ranked = result.matches
      .map((m) => ({ ...m, confidence: Math.min(1, Math.max(0, m.confidence)) }))
      .filter((m) => eventsById.has(m.eventId))
      .sort((a, b) => b.confidence - a.confidence);

    let autoCount = 0;
    let autoXp = 0;
    let lastSource: ExternalEvent['source'] = fresh[0]!.source;
    for (const m of ranked) {
      const event = eventsById.get(m.eventId)!;
      const task = candidates.find((t) => t.id === m.taskId && t.status === 'open');
      if (!task || usedTasks.has(task.id) || usedEvents.has(event.id) || m.confidence < askAt) continue;
      const evidence = completionEvidence(event, task, candidates);
      if (evidence === 'conflict') continue;
      usedTasks.add(task.id);
      usedEvents.add(event.id);
      const label = eventLabel(event);
      const pct = `${Math.round(m.confidence * 100)}% sure`;

      if (evidence === 'exact' && m.confidence >= autoCompleteAt) {
        autoCount++;
        lastSource = event.source;
        const opts: CompletionOptions = { by: 'integration', eventId: event.id, eventLabel: label };
        const done = this.applyCompletion(task, opts, `${label} · ${m.rationale} (${pct})`);
        autoXp += done.xp;
        if (autoCount <= BATCH_QUIET_AFTER) this.notify(this.completionDraft(done, opts));
      } else {
        const proposal: CompletionProposal = {
          id: this.id('prop'),
          taskId: task.id,
          event,
          confidence: m.confidence,
          rationale: m.rationale,
          createdAt: this.iso(),
          status: 'pending',
        };
        this.state.proposals.unshift(proposal);
        this.notify(copy.completionProposal(this.voice(), { proposalId: proposal.id, taskId: task.id, title: task.title, eventLabel: label }), {
          activity: { kind: 'completion-proposal', text: `${label}: is “${task.title}” done?`, detail: `${m.rationale} (${pct})` },
        });
      }
    }
    if (autoCount > BATCH_QUIET_AFTER) {
      this.notify(copy.batchCompleted(this.voice(), { count: autoCount, xp: autoXp, source: sourceLabel(lastSource) }));
    }
    markProcessed();
    this.commit();
  }

  resolveProposal(id: string, accept: boolean): void {
    const proposal = this.state.proposals.find((p) => p.id === id && p.status === 'pending');
    if (!proposal) throw new EngineError('not-found', 'That suggestion is no longer available.');
    proposal.status = accept ? 'accepted' : 'rejected';
    const task = this.openTasks().find((t) => t.id === proposal.taskId);
    if (accept && task) {
      const opts: CompletionOptions = { by: 'integration', eventId: proposal.event.id, eventLabel: eventLabel(proposal.event) };
      const done = this.applyCompletion(task, opts, `${opts.eventLabel} · confirmed by you`);
      this.notify(this.completionDraft(done, opts));
    }
    this.commit();
  }

  setIntegrationStatus(id: string, status: IntegrationStatus): void {
    this.state.integrations[id] = status;
    this.commit();
  }

  // ---- notifications ------------------------------------------------------

  act(notificationId: string, action: ActionId): void {
    const n = this.recent.get(notificationId);
    if (!n) return;
    const { taskId, proposalId } = n.ref ?? {};
    if (n.ref?.sessionId && (action === 'break' || action === 'again' || action === 'finish')) {
      if (this.state.focus.current?.id === n.ref.sessionId) this.focus({ type: action, id: n.ref.sessionId });
      return;
    }
    if (action === 'accept' && proposalId) this.resolveProposal(proposalId, true);
    else if (action === 'reject' && proposalId) this.resolveProposal(proposalId, false);
    else if (action === 'undo' && taskId) this.reopenTask(taskId);
    else if (action === 'complete' && taskId && this.openTasks().some((t) => t.id === taskId)) this.completeTask(taskId, { by: 'user' });
  }

  /** Emits a notification without any task context; used for status messages from outside the engine. */
  announce(draft: NotificationDraft): IslandNotification | undefined {
    return this.notify(draft);
  }

  /** Call after swapping the agent so the UI shows which one is reading notes. */
  syncAgent(): void {
    this.runtime.agentMode = this.deps.agent.name;
    this.emit();
  }

  noteDegraded(): void {
    const last = this.state.alerts.degradedAt ? Date.parse(this.state.alerts.degradedAt) : 0;
    this.runtime.agentMode = 'offline';
    if (this.now().getTime() - last >= DEGRADED_REPEAT_MS) {
      this.state.alerts.degradedAt = this.iso();
      this.notify(copy.degraded(this.voice()));
    }
    this.commit();
  }

  // ---- settings -----------------------------------------------------------

  setSettings(patch: Partial<Settings>): void {
    const next: Settings = { ...this.state.settings, ...patch };
    if (!isValidTimeZone(next.timezone)) throw new EngineError('invalid', `Unknown time zone “${next.timezone}”.`);
    if (!Number.isInteger(next.streakReminderHour) || next.streakReminderHour < -1 || next.streakReminderHour > 23) {
      throw new EngineError('invalid', 'The reminder hour must be between 0 and 23, or -1 to turn it off.');
    }
    if (!(next.askAt >= 0 && next.askAt <= next.autoCompleteAt && next.autoCompleteAt <= 1)) {
      throw new EngineError('invalid', 'Confidence thresholds must satisfy 0 ≤ ask ≤ auto-complete ≤ 1.');
    }
    if (!(MOTION_STYLES as readonly string[]).includes(next.motion)) {
      throw new EngineError('invalid', `Motion must be one of ${MOTION_STYLES.join(', ')}.`);
    }
    if (!(IDLE_BEHAVIORS as readonly string[]).includes(next.idle)) {
      throw new EngineError('invalid', `Idle behaviour must be one of ${IDLE_BEHAVIORS.join(', ')}.`);
    }
    if (!(next.soundVolume >= 0 && next.soundVolume <= 1)) throw new EngineError('invalid', 'Volume must be between 0 and 1.');
    if (!Number.isInteger(next.idleSeconds) || next.idleSeconds < 5 || next.idleSeconds > 3600) {
      throw new EngineError('invalid', 'The idle delay must be between 5 and 3600 seconds.');
    }
    const wasFocused = this.quiet();
    this.state.settings = {
      timezone: next.timezone,
      professionalMode: Boolean(next.professionalMode),
      motion: next.motion,
      islets: Boolean(next.islets),
      sound: Boolean(next.sound),
      soundVolume: next.soundVolume,
      banners: Boolean(next.banners),
      idle: next.idle,
      idleSeconds: next.idleSeconds,
      focusMode: Boolean(next.focusMode),
      streakReminderHour: next.streakReminderHour,
      autoCompleteAt: next.autoCompleteAt,
      askAt: next.askAt,
    };
    this.updateQuietMode(wasFocused);
    this.commit();
  }

  // The service and the demo each own one engine. Only the next deadline needs a timer.
  private clockActive = false;
  private deadlineTimer?: ReturnType<typeof setTimeout>;

  startFocusClock(): () => void {
    this.clockActive = true;
    this.armDeadline();
    return () => {
      this.clockActive = false;
      clearTimeout(this.deadlineTimer);
    };
  }

  private armDeadline(): void {
    clearTimeout(this.deadlineTimer);
    const current = this.state.focus.current;
    if (!this.clockActive || current?.status !== 'running') return;
    const delay = focusRemainingMs(current, this.now().getTime());
    this.deadlineTimer = setTimeout(() => {
      if (!this.finishDueSession(this.now().getTime())) this.armDeadline();
    }, delay);
  }

  /** Used on suspend and before shutdown. Resuming always requires an explicit action. */
  pauseFocus(): void {
    const current = this.state.focus.current;
    if (current?.status === 'running') this.focus({ type: 'pause', id: current.id });
  }

  focus(action: FocusAction): void {
    const now = this.now().getTime();
    const focus = this.state.focus;
    const due = this.finishDueSession(now);
    const wasQuiet = this.quiet();
    const current = focus.current;
    if (action.type === 'start' || action.type === 'preferences') {
      const p = action.preferences;
      const valid = (value: number, max: number) => Number.isInteger(value) && value >= 1 && value <= max;
      if (!p || !valid(p.focusMinutes, 180) || !valid(p.breakMinutes, 60) ||
          !valid(p.goalMinutes, 1440) || typeof p.reminders !== 'boolean') {
        throw new EngineError('invalid', 'Choose 1–180 focus minutes, 1–60 break minutes and a daily goal of 1–1440 minutes.');
      }
      if (action.type === 'start') {
        if (current) throw new EngineError('invalid', 'Finish the current timer first.');
        const task = action.taskId === undefined ? undefined : this.requireOpen(action.taskId);
        focus.current = this.newSession(now, 'focus', p.focusMinutes, p.breakMinutes, task);
      }
      focus.preferences = { ...p };
    } else {
      if (!current || current.id !== action.id) throw new EngineError('invalid', 'This timer has already changed.');
      // A user click at the deadline must never cancel or undo the earned reward.
      if (due && (action.type === 'pause' || action.type === 'stop')) return;
      this.changeSession(current, action.type, now);
    }
    this.armDeadline();
    this.updateQuietMode(wasQuiet);
    this.commit();
  }

  private newSession(now: number, kind: FocusSession['kind'], minutes: number, breakMinutes: number, task?: Task): FocusSession {
    return {
      id: this.id('focus'), kind, status: 'running', durationMs: minutes * 60_000, breakMinutes,
      startedAt: now, runningSince: now, elapsedMs: 0, xp: 0, goalXp: 0,
      ...(task ? { taskId: task.id, taskTitle: task.title } : {}),
    };
  }

  private changeSession(session: FocusSession, action: FocusAction['type'], now: number): void {
    const focus = this.state.focus;
    if (action === 'pause' && session.status === 'running') {
      session.elapsedMs = session.durationMs - focusRemainingMs(session, now);
      delete session.runningSince;
      session.status = 'paused';
      return;
    }
    if (action === 'resume' && session.status === 'paused') {
      session.runningSince = now;
      session.status = 'running';
      return;
    }
    if (action === 'stop' && session.status !== 'completed') {
      session.elapsedMs = session.durationMs - focusRemainingMs(session, now);
      delete session.runningSince;
      session.endedAt = now;
      session.status = 'cancelled';
      focus.history.push(session);
      focus.current = null;
      return;
    }
    if (session.status === 'completed') {
      if (action === 'finish') {
        focus.current = null;
        return;
      }
      const task = this.openTasks().find(t => t.id === session.taskId);
      if (action === 'break' && session.kind === 'focus') {
        focus.current = this.newSession(now, 'break', session.breakMinutes, session.breakMinutes, task);
        return;
      }
      if (action === 'again') {
        const minutes = session.kind === 'focus' ? session.durationMs / 60_000 : focus.preferences.focusMinutes;
        focus.current = this.newSession(now, 'focus', minutes, session.breakMinutes, task);
        return;
      }
    }
    throw new EngineError('invalid', 'This timer action is no longer available.');
  }

  private finishDueSession(now: number): boolean {
    const { focus, settings, progress } = this.state;
    const session = focus.current;
    if (session?.status !== 'running' || focusRemainingMs(session, now) > 0) return false;
    const wasQuiet = this.quiet();
    const endedAt = session.runningSince! + session.durationMs - session.elapsedMs;
    const day = dayKey(new Date(endedAt), settings.timezone);
    const minutes = session.durationMs / 60_000;
    const work = session.kind === 'focus';
    session.status = 'completed';
    session.endedAt = endedAt;
    session.day = day;
    session.elapsedMs = session.durationMs;
    delete session.runningSince;
    if (work) {
      session.xp = sessionXp(minutes);
      const total = focusToday(focus, day).minutes + minutes;
      if (total >= focus.preferences.goalMinutes && !focus.history.some(s => s.day === day && s.goalXp > 0)) {
        session.goalXp = 15;
      }
      progress.xp += session.xp + session.goalXp;
    }
    focus.history.push(session);
    this.armDeadline();
    const xp = session.xp + session.goalXp;
    const summary = work
      ? `${minutes} min focused.${session.goalXp ? ' Daily goal reached!' : ''}`
      : 'Break complete. Ready to focus?';
    const text = work && focus.preferences.reminders ? `${summary} Stretch and grab some water.` : summary;
    const detail = [session.taskTitle, xp ? `+${xp} XP` : ''].filter(Boolean).join(' · ');
    this.notify({
      kind: 'focus-ended', text, mood: work ? 'celebrating' : 'chatty', priority: 2,
      ttlMs: 12000, confetti: work, ...(xp ? { xp } : {}), ref: { sessionId: session.id },
      actions: [
        ...(work ? [{ id: 'break', label: 'Take a break', intent: 'primary' } as const] : []),
        { id: 'again', label: 'Focus again', intent: work ? 'secondary' : 'primary' },
        { id: 'finish', label: 'Finish', intent: 'secondary' },
      ],
    }, { activity: { kind: 'focus-ended', text: work ? summary : `${minutes} min break completed.`, detail } });
    this.updateQuietMode(wasQuiet);
    this.commit();
    return true;
  }

  private quiet(): boolean {
    return this.state.settings.focusMode || timedFocus(this.state.focus);
  }

  private updateQuietMode(wasQuiet: boolean): void {
    if (!wasQuiet && this.quiet()) {
      this.runtime.heldCount = 0;
      this.heldCompleted = 0;
    } else if (wasQuiet && !this.quiet() && (this.runtime.heldCount > 0 || this.heldCompleted > 0)) {
      const digest = copy.digest(this.voice(), { completed: this.heldCompleted, held: this.runtime.heldCount });
      this.runtime.heldCount = 0;
      this.heldCompleted = 0;
      this.notify(digest);
    }
  }

  // ---- time-based behaviour ----------------------------------------------

  /** Call about once a minute: fires deadline, overdue and streak-risk alerts and tidies old data. */
  tick(): void {
    if (this.runtime.saveFailed) void this.retrySave();
    const now = this.now();
    const nowMs = now.getTime();
    let checkpoint = false;
    if (!this.finishDueSession(nowMs)) {
      const session = this.state.focus.current;
      if (session?.status === 'running' && nowMs > session.runningSince!) {
        session.elapsedMs = session.durationMs - focusRemainingMs(session, nowMs);
        session.runningSince = nowMs;
        checkpoint = true;
      }
    }
    const { timezone, streakReminderHour } = this.state.settings;
    let changed = false;

    for (const task of this.openTasks()) {
      if (!task.due) continue;
      const dueMs = dueToEpoch(task.due, timezone);
      if (Number.isNaN(dueMs)) continue;
      const untilDue = dueMs - nowMs;
      if (untilDue > 0 && untilDue <= DEADLINE_WINDOW_MS && !task.dueAlertedAt && dueHasTime(task.due)) {
        task.dueAlertedAt = this.iso();
        this.notify(copy.deadline(this.voice(), { taskId: task.id, title: task.title, minutes: Math.max(1, Math.round(untilDue / 60_000)) }));
        changed = true;
      } else if (untilDue <= 0 && !task.overdueAlertedAt && Date.parse(task.createdAt) < dueMs) {
        task.overdueAlertedAt = this.iso();
        if (dueHasTime(task.due) && -untilDue < OVERDUE_GRACE_MS) {
          this.notify(copy.overdue(this.voice(), { taskId: task.id, title: task.title }));
        }
        changed = true;
      }
    }

    const today = dayKey(now, timezone);
    const { streak } = this.state.progress;
    if (
      streakReminderHour >= 0 &&
      localParts(now, timezone).hour >= streakReminderHour &&
      this.state.alerts.streakRiskDay !== today &&
      streakAtRisk(streak, today) &&
      this.openTasks().length > 0
    ) {
      this.state.alerts.streakRiskDay = today;
      this.notify(copy.streakRisk(this.voice(), { days: streak.current }));
      changed = true;
    }

    for (const p of this.state.proposals) {
      if (p.status === 'pending' && nowMs - Date.parse(p.createdAt) > PROPOSAL_TTL_MS) {
        p.status = 'expired';
        changed = true;
      }
    }
    if (this.prune()) changed = true;
    if (changed) this.commit();
    else {
      // The clients already know the deadline. Only publish a new snapshot on day rollover.
      if (checkpoint) this.enqueueSave();
      if (today !== this.emittedDay) this.emit();
    }
  }

  // ---- internals ----------------------------------------------------------

  private openTasks(): Task[] {
    return this.state.tasks.filter((t) => t.status === 'open');
  }

  private requireOpen(id: string): Task {
    const task = this.state.tasks.find((t) => t.id === id);
    if (!task) throw new EngineError('not-found', 'That task no longer exists.');
    if (task.status !== 'open') throw new EngineError('invalid', 'That task is already finished.');
    return task;
  }

  private buildTask(ex: ExtractedTask, origin: Task['origin'], noteId?: string): Task | undefined {
    if (!ex.title.trim()) return undefined;
    const due = ex.due && isValidDue(ex.due) ? ex.due : undefined;
    return {
      id: this.id('task'),
      title: cleanTitle(ex.title),
      ...(ex.details?.trim() ? { details: ex.details.trim() } : {}),
      status: 'open',
      effort: ex.effort,
      priority: ex.priority,
      ...(due ? { due } : {}),
      createdAt: this.iso(),
      origin,
      ...(noteId ? { noteId } : {}),
      links: ex.links,
    };
  }

  private applyCompletion(task: Task, options: CompletionOptions, activityDetail?: string): CompletionResult {
    const today = dayKey(this.now(), this.state.settings.timezone);
    const { progress } = this.state;
    const streakBefore = { ...progress.streak };
    const streakAfter = advanceStreak(streakBefore, today);
    const award = xpForCompletion(task, streakAfter.current);
    const levelBefore = levelForXp(progress.xp);

    progress.xp += award.xp;
    progress.totalCompleted += 1;
    progress.streak = streakAfter;
    task.status = 'done';
    task.completion = {
      at: this.iso(),
      by: options.by ?? 'user',
      xp: award.xp,
      ...(options.eventId ? { eventId: options.eventId } : {}),
      streakBefore,
    };
    if (this.quiet()) this.heldCompleted++;
    this.log('task', `Completed “${task.title}” (+${award.xp} XP)`, activityDetail);
    this.prune();
    return { task, xp: award.xp, levelBefore, levelAfter: levelForXp(progress.xp) };
  }

  private completionDraft(result: CompletionResult, options: CompletionOptions): NotificationDraft {
    const { streak } = this.state.progress;
    const leveledUp = result.levelAfter > result.levelBefore;
    const stageChanged = mascotStage(result.levelAfter) > mascotStage(result.levelBefore);
    const streakAdvanced = result.task.completion?.streakBefore.current !== streak.current;
    return copy.taskCompleted(this.voice(), {
      taskId: result.task.id,
      title: result.task.title,
      xp: result.xp,
      byIntegration: options.by === 'integration',
      ...(options.eventLabel ? { eventLabel: options.eventLabel } : {}),
      ...(leveledUp ? { newLevel: result.levelAfter } : {}),
      ...(stageChanged ? { unlock: STAGE_UNLOCKS[mascotStage(result.levelAfter)].unlock } : {}),
      ...(streakAdvanced && isStreakMilestone(streak.current) ? { streakMilestone: streak.current } : {}),
    });
  }

  private notify(
    draft: NotificationDraft,
    extra: { activity?: { kind: ActivityItem['kind']; text: string; detail?: string } } = {},
  ): IslandNotification | undefined {
    const n: IslandNotification = { ...draft, id: this.id('ntf'), createdAt: this.iso() };
    if (extra.activity) this.log(extra.activity.kind, extra.activity.text, extra.activity.detail);
    else if (n.kind !== 'task-completed') this.log(n.kind, n.text);

    if (this.quiet() && n.priority < 3 && n.kind !== 'focus-ended') {
      this.runtime.heldCount++;
      return undefined;
    }
    this.recent.set(n.id, n);
    if (this.recent.size > MAX_RECENT_NOTIFICATIONS) this.recent.delete(this.recent.keys().next().value!);
    // Listeners check a notification against the current state, so they must see that state first.
    this.emit();
    for (const listener of this.listeners) this.safely(() => listener({ type: 'notification', notification: n }));
    return n;
  }

  private log(kind: ActivityItem['kind'], text: string, detail?: string): void {
    this.state.activity.unshift({ id: this.id('act'), at: this.iso(), kind, text, ...(detail ? { detail } : {}) });
    this.state.activity.length = Math.min(this.state.activity.length, MAX_ACTIVITY);
  }

  private prune(): boolean {
    const finished = this.state.tasks.filter((t) => t.status !== 'open');
    if (finished.length <= MAX_FINISHED_TASKS) return false;
    const stamp = (t: Task) => t.completion?.at ?? t.createdAt;
    const drop = new Set(finished.sort((a, b) => stamp(b).localeCompare(stamp(a))).slice(MAX_FINISHED_TASKS).map((t) => t.id));
    this.state.tasks = this.state.tasks.filter((t) => !drop.has(t.id));
    return true;
  }

  private beginWork(label: string): void {
    this.busy++;
    this.runtime.agentBusy = true;
    this.runtime.agentLabel = label;
    this.emit();
  }

  private endWork(): void {
    this.busy = Math.max(0, this.busy - 1);
    if (this.busy === 0) {
      this.runtime.agentBusy = false;
      delete this.runtime.agentLabel;
    }
    this.emit();
  }

  private commit(): void {
    this.enqueueSave();
    this.emit();
  }

  private enqueueSave(): void {
    this.writes = this.writes.then(async () => {
      try {
        await this.deps.storage.save(this.state);
        if (this.runtime.saveFailed) {
          this.runtime.saveFailed = false;
          this.emit();
        }
      } catch (error) {
        this.runtime.saveFailed = true;
        this.emit();
        this.deps.onError?.(error);
      }
    });
  }

  private emit(): void {
    this.rev++;
    this.emittedDay = dayKey(this.now(), this.state.settings.timezone);
    if (this.listeners.size === 0) return;
    const snapshot = this.snapshot();
    for (const listener of this.listeners) this.safely(() => listener({ type: 'snapshot', snapshot }));
  }

  private safely(fn: () => void): void {
    try {
      fn();
    } catch (error) {
      this.deps.onError?.(error);
    }
  }

  private voice(): Voice {
    return {
      professional: this.state.settings.professionalMode,
      pick: (options) => options[Math.floor(this.rng() * options.length)]!,
    };
  }

  private dueLabelInline(due: string): string {
    const label = formatDue(due, this.now(), this.state.settings.timezone);
    return /^(Today|Tomorrow|Yesterday)/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label;
  }

  private iso(): string {
    return this.now().toISOString();
  }

  private id(prefix: string): string {
    this.seq++;
    return `${prefix}_${this.now().getTime().toString(36)}${this.seq.toString(36)}${Math.floor(this.rng() * 36 ** 4).toString(36)}`;
  }
}
