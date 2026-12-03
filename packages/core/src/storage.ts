import type { AppState, Settings } from './types';
import { emptyStreak } from './gamification';
import { initialFocus, restoreFocus } from './focus';

export interface Storage {
  load(): Promise<AppState | null>;
  save(state: AppState): Promise<void>;
}

export class MemoryStorage implements Storage {
  constructor(public state: AppState | null = null) {}

  async load(): Promise<AppState | null> {
    return this.state ? structuredClone(this.state) : null;
  }

  async save(state: AppState): Promise<void> {
    this.state = structuredClone(state);
  }
}

export function defaultSettings(timezone: string): Settings {
  return {
    timezone,
    professionalMode: false,
    motion: 'random',
    islets: true,
    sound: true,
    soundVolume: 0.6,
    banners: true,
    idle: 'hide',
    idleSeconds: 30,
    focusMode: false,
    streakReminderHour: 18,
    autoCompleteAt: 0.85,
    askAt: 0.5,
  };
}

export function createInitialState(timezone: string): AppState {
  return {
    version: 1,
    focus: initialFocus(),
    welcome: { name: 'Islet', status: 'new' },
    tasks: [],
    notes: [],
    proposals: [],
    activity: [],
    processedEventIds: [],
    progress: { xp: 0, streak: emptyStreak(), totalCompleted: 0 },
    settings: defaultSettings(timezone),
    integrations: {},
    alerts: {},
  };
}

/** Fills in anything a state written by an older build might lack. */
export function hydrateState(stored: AppState, timezone: string): AppState {
  const fresh = createInitialState(timezone);
  return {
    ...fresh,
    ...stored,
    focus: restoreFocus(stored.focus),
    welcome: stored.welcome ?? { name: 'Islet', status: 'skipped' },
    progress: { ...fresh.progress, ...stored.progress, streak: { ...fresh.progress.streak, ...stored.progress?.streak } },
    settings: { ...fresh.settings, ...stored.settings },
    alerts: { ...stored.alerts },
    integrations: { ...stored.integrations },
  };
}
