import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { timedFocus } from '@islet/core';
import type { IslandNotification, Mood, NotePreview, NotificationAction, Snapshot } from '@islet/core';
import type { IsletClient } from './client';
import { desktop } from './desktop';
import { reducedMotion } from './motion';
import { chimeFor, playChime, unlockAudio } from './sound';
import { NotificationQueue, isStale } from './notify-queue';
import { useFileDrop } from './useFileDrop';
import type { DropState } from './useFileDrop';

export type Tab = 'tasks' | 'notes' | 'activity' | 'settings';
/** `drop` is the card that opens while a file is held over the island and the mascot is eating it. */
export type IslandMode = 'collapsed' | 'notify' | 'panel' | 'drop';
/** How long since the island last had something to say: awake, dozing in a smaller pill, or slid away behind the screen edge. */
export type IdleLevel = 'awake' | 'drowsy' | 'away';
/** After dozing, a hiding island waits this long before it slides away. */
const SLIDE_AWAY_AFTER_MS = 5000;
export interface Burst {
  id: number;
  big: boolean;
}

const MIN_BUSY_MS = 750;
const GAP_BETWEEN_NOTIFICATIONS_MS = 380;

function showBanner(text: string): void {
  if (desktop) {
    desktop.notify('Islet', text);
    return;
  }
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification('Islet', { body: text, silent: true });
    } catch {
      /* some browsers only allow this from a service worker */
    }
  }
}

const DROP_MOOD: Record<DropState['phase'], Mood> = {
  idle: 'idle',
  over: 'idle',
  swallow: 'idle',
  chew: 'idle',
  reading: 'thinking',
  done: 'celebrating',
  error: 'alert',
};

export function tabFor(n: IslandNotification): Tab {
  if (n.kind === 'digest') return 'activity';
  if (n.kind === 'degraded') return 'settings';
  return 'tasks';
}

export interface IslandController {
  notePreview: NotePreview | null;
  setNotePreview(preview: NotePreview | null): void;
  snapshot: Snapshot | null;
  mode: IslandMode;
  mood: Mood;
  notification: IslandNotification | null;
  busyLabel: string | null;
  panelOpen: boolean;
  tab: Tab;
  online: boolean;
  error: string | null;
  burst: Burst | null;
  drop: DropState;
  /** Messages that came and went while you were not looking. Cleared when the panel opens. */
  unread: number;
  idle: IdleLevel;
  setTab(tab: Tab): void;
  openPanel(tab?: Tab): void;
  closePanel(): void;
  togglePanel(): void;
  dismiss(): void;
  setHover(hover: boolean): void;
  openFor(n: IslandNotification): void;
  runAction(n: IslandNotification, action: NotificationAction): void;
  report(error: unknown): void;
  clearError(): void;
}

export function useIslandController(client: IsletClient): IslandController {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(() => client.snapshot());
  const [current, setCurrent] = useState<IslandNotification | null>(null);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [notePreview, setNotePreview] = useState<NotePreview | null>(null);
  const [tab, setTab] = useState<Tab>('tasks');
  const [hover, setHover] = useState(false);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [burst, setBurst] = useState<Burst | null>(null);
  const [unread, setUnread] = useState(0);
  const [idle, setIdle] = useState<IdleLevel>('awake');
  const idleRef = useRef<IdleLevel>('awake');
  idleRef.current = idle;

  const snapshotRef = useRef(snapshot);
  const queue = useRef(new NotificationQueue());
  const currentRef = useRef<IslandNotification | null>(null);
  const panelOpenRef = useRef(false);
  const remaining = useRef(0);
  const pumpTimer = useRef<number | undefined>(undefined);
  const busyTimer = useRef<number | undefined>(undefined);
  const busySince = useRef(0);
  const burstId = useRef(0);
  panelOpenRef.current = panelOpen;

  // Dragging a file onto the island. While it runs, the island belongs to it: messages wait, and so do their sounds.
  const drop = useFileDrop(client, {
    settings: () => {
      const state = snapshotRef.current?.state;
      return state && timedFocus(state.focus) ? { ...state.settings, focusMode: true } : state?.settings;
    },
    reviewPending: Boolean(notePreview),
    onFinished: (preview) => {
      if (preview) {
        setNotePreview(preview);
        openPanel('notes');
      }
    },
  });
  const dropActive = drop.phase !== 'idle';
  const dropActiveRef = useRef(false);
  dropActiveRef.current = dropActive;

  const pump = useCallback(() => {
    if (currentRef.current) return;
    const next = queue.current.next((n) => isStale(n, snapshotRef.current));
    if (!next) return;
    currentRef.current = next;
    remaining.current = next.ttlMs;
    setCurrent(next);
    const state = snapshotRef.current?.state;
    const settings = state?.settings;
    if (next.confetti && settings && !settings.professionalMode && !reducedMotion()) {
      setBurst({ id: ++burstId.current, big: next.ttlMs > 6000 });
    }
    if (state && settings && !settings.focusMode && !dropActiveRef.current && !timedFocus(state.focus)) {
      if (settings.sound) playChime(chimeFor(next), settings.soundVolume);
      // Someone who is not looking at the island gets a desktop banner for anything that needs them.
      if (settings.banners && next.priority >= 2 && (idleRef.current !== 'awake' || document.hidden)) showBanner(next.text);
    }
  }, []);

  const dismiss = useCallback(() => {
    currentRef.current = null;
    setCurrent(null);
    window.clearTimeout(pumpTimer.current);
    pumpTimer.current = window.setTimeout(pump, GAP_BETWEEN_NOTIFICATIONS_MS);
  }, [pump]);

  useEffect(() => {
    snapshotRef.current = client.snapshot();
    setSnapshot(snapshotRef.current);
    const off = client.subscribe((event) => {
      if (event.type === 'snapshot') {
        const snap = event.snapshot;
        const previous = snapshotRef.current;
        snapshotRef.current = snap;
        setSnapshot(snap);
        if (timedFocus(snap.state.focus) && (!previous || !timedFocus(previous.state.focus))) {
          queue.current.clearRoutine();
          if (currentRef.current && currentRef.current.priority < 3) dismiss();
        } else if (currentRef.current?.kind === 'focus-ended' && isStale(currentRef.current, snap)) {
          dismiss();
        }
        if (snap.runtime.agentBusy) {
          window.clearTimeout(busyTimer.current);
          if (!busySince.current) busySince.current = Date.now();
          setBusyLabel(snap.runtime.agentLabel ?? 'Working on it');
        } else if (busySince.current) {
          // Keep the "thinking" state up long enough to be seen, even when the work was instant.
          const wait = Math.max(0, MIN_BUSY_MS - (Date.now() - busySince.current));
          busySince.current = 0;
          window.clearTimeout(busyTimer.current);
          busyTimer.current = window.setTimeout(() => setBusyLabel(null), wait);
        }
      } else if (event.type === 'notification') {
        queue.current.push(event.notification);
        pump();
      } else {
        setOnline(event.online);
      }
    });
    return () => {
      off();
      window.clearTimeout(pumpTimer.current);
      window.clearTimeout(busyTimer.current);
    };
  }, [client, pump, dismiss]);

  useEffect(() => {
    if (!current || current.ttlMs === 0 || hover || busyLabel || dropActive) return;
    const target = current;
    const started = Date.now();
    const timer = window.setTimeout(() => {
      // It ran out without being answered, so it waits in the unread count.
      if (!panelOpenRef.current) setUnread((n) => n + 1);
      dismiss();
    }, Math.max(0, remaining.current));
    return () => {
      window.clearTimeout(timer);
      if (currentRef.current === target) remaining.current -= Date.now() - started;
    };
  }, [current, hover, busyLabel, dropActive, dismiss]);

  useEffect(() => {
    if (!error) return;
    const id = window.setTimeout(() => setError(null), 7000);
    return () => window.clearTimeout(id);
  }, [error]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (panelOpenRef.current) setPanelOpen(false);
      else if (currentRef.current) dismiss();
    };
    const onDown = (e: PointerEvent) => {
      if (panelOpenRef.current && !(e.target as Element | null)?.closest?.('.island')) setPanelOpen(false);
    };
    const onBlur = () => {
      if (desktop) setPanelOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('blur', onBlur);
    const offToggle = desktop?.onTogglePanel(() => {
      setUnread(0);
      setPanelOpen((open) => !open);
    });
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      offToggle?.();
    };
  }, [dismiss]);

  useEffect(() => {
    // Only the island itself (or an open panel, so files can be dropped on it) should catch the mouse;
    // everywhere else the transparent window must let clicks through to the apps underneath.
    // A file being dragged keeps the window catching events for the whole drag, so the card opening under the cursor
    // cannot make the window let go of it.
    desktop?.setInteractive(panelOpen || hover || dropActive);
    desktop?.setFocusable(panelOpen);
  }, [panelOpen, hover, dropActive]);

  // Quiet for a while: doze off, then (if asked to) slide away. Anything happening or any hover wakes it.
  const idleMode = snapshot?.state.settings.idle ?? 'stay';
  const idleSeconds = snapshot?.state.settings.idleSeconds ?? 30;
  const session = snapshot?.state.focus.current;
  const hasTimer = session?.status === 'running' || session?.status === 'paused';
  const engaged = Boolean(hasTimer || current || busyLabel || panelOpen || hover || error || dropActive || snapshot?.runtime.saveFailed);
  useEffect(() => {
    if (engaged || idleMode === 'stay') {
      setIdle('awake');
      return;
    }
    const doze = window.setTimeout(() => setIdle('drowsy'), idleSeconds * 1000);
    const slide = idleMode === 'hide' ? window.setTimeout(() => setIdle('away'), idleSeconds * 1000 + SLIDE_AWAY_AFTER_MS) : undefined;
    return () => {
      window.clearTimeout(doze);
      window.clearTimeout(slide);
    };
  }, [engaged, idleMode, idleSeconds]);

  const openPanel = useCallback((next?: Tab) => {
    if (next) setTab(next);
    setUnread(0);
    setPanelOpen(true);
  }, []);
  const closePanel = useCallback(() => setPanelOpen(false), []);
  const togglePanel = useCallback(() => {
    setUnread(0);
    setPanelOpen((open) => !open);
  }, []);
  const report = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), []);
  const clearError = useCallback(() => setError(null), []);

  const openFor = useCallback(
    (n: IslandNotification) => {
      openPanel(tabFor(n));
      dismiss();
    },
    [openPanel, dismiss],
  );

  const runAction = useCallback(
    (n: IslandNotification, action: NotificationAction) => {
      if (action.id === 'open') {
        openPanel(tabFor(n));
      } else if (action.id !== 'dismiss') {
        client.act(n.id, action.id).catch(report);
      }
      dismiss();
    },
    [client, dismiss, openPanel, report],
  );

  const settings = snapshot?.state.settings;
  const mode: IslandMode = dropActive ? 'drop' : panelOpen ? 'panel' : busyLabel || current ? 'notify' : 'collapsed';
  function pickMood(): Mood {
    if (dropActive) return DROP_MOOD[drop.phase];
    if (current?.kind === 'focus-ended') return current.mood;
    if (session?.status === 'running') return session.kind === 'focus' ? 'thinking' : 'sleeping';
    if (settings?.focusMode || session?.status === 'paused') return 'sleeping';
    if (busyLabel) return 'thinking';
    return current?.mood ?? (idle !== 'awake' ? 'sleeping' : 'idle');
  }

  return {
    notePreview,
    setNotePreview,
    snapshot,
    mode,
    mood: pickMood(),
    notification: current,
    busyLabel,
    panelOpen,
    tab,
    online,
    error,
    burst,
    drop,
    unread,
    idle,
    setTab,
    openPanel,
    closePanel,
    togglePanel,
    dismiss,
    setHover,
    openFor,
    runAction,
    report,
    clearError,
  };
}
