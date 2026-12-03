export interface FocusPreferences {
  focusMinutes: number;
  breakMinutes: number;
  goalMinutes: number;
  reminders: boolean;
}

export interface FocusSession {
  id: string;
  kind: 'focus' | 'break';
  status: 'running' | 'paused' | 'completed' | 'cancelled';
  taskId?: string;
  taskTitle?: string;
  durationMs: number;
  breakMinutes: number;
  /** Active time through the most recent checkpoint. All timestamps are Unix milliseconds. */
  elapsedMs: number;
  runningSince?: number;
  startedAt: number;
  endedAt?: number;
  /** Local calendar day of completion, fixed even if the user changes time zones. */
  day?: string;
  xp: number;
  goalXp: number;
}

export interface FocusState {
  preferences: FocusPreferences;
  current: FocusSession | null;
  history: FocusSession[];
}

export type FocusAction =
  | { type: 'start'; preferences: FocusPreferences; taskId?: string }
  | { type: 'preferences'; preferences: FocusPreferences }
  | { type: 'pause' | 'resume' | 'stop' | 'break' | 'again' | 'finish'; id: string };

export function initialFocus(): FocusState {
  return {
    preferences: { focusMinutes: 25, breakMinutes: 5, goalMinutes: 120, reminders: true },
    current: null,
    history: [],
  };
}

export function restoreFocus(stored?: FocusState): FocusState {
  const fresh = initialFocus();
  if (!stored) return fresh;
  const current = stored.current ? { ...stored.current } : null;
  // An interrupted process only knows how much active time reached the last checkpoint.
  if (current?.status === 'running') {
    current.status = 'paused';
    delete current.runningSince;
  }
  return { current, preferences: { ...fresh.preferences, ...stored.preferences }, history: stored.history ?? [] };
}

export function focusRemainingMs(session: FocusSession, now: number): number {
  const liveMs = session.runningSince === undefined ? 0 : Math.max(0, now - session.runningSince);
  return Math.max(0, session.durationMs - session.elapsedMs - liveMs);
}

export function formatFocusTime(ms: number): string {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  const minutes = Math.floor(seconds / 60);
  return String(minutes).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}

export function focusToday(focus: FocusState, day: string) {
  let minutes = 0;
  let sessions = 0;
  for (const entry of focus.history) {
    if (entry.day !== day || entry.kind !== 'focus' || entry.status !== 'completed') continue;
    minutes += entry.durationMs / 60_000;
    sessions++;
  }
  return { minutes, sessions };
}

export function timedFocus(focus: FocusState): boolean {
  return focus.current?.kind === 'focus' && focus.current.status === 'running';
}

export function sessionXp(minutes: number): number {
  if (minutes >= 50) return 10;
  if (minutes >= 25) return 5;
  if (minutes >= 5) return 2;
  return 0;
}
