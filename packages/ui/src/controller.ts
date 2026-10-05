import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { IslandNotification, Mood, NotificationAction, Snapshot } from '@islet/core';
import type { IsletClient } from './client';
import { desktop } from './desktop';
import { reducedMotion } from './motion';
import { NotificationQueue, isStale } from './notify-queue';

export type Tab = 'tasks' | 'notes' | 'activity' | 'settings';
export type IslandMode = 'collapsed' | 'notify' | 'panel';
export interface Burst {
  id: number;
  big: boolean;
}

const MIN_BUSY_MS = 750;
const GAP_BETWEEN_NOTIFICATIONS_MS = 380;

export function tabFor(n: IslandNotification): Tab {
  if (n.kind === 'digest') return 'activity';
  if (n.kind === 'degraded') return 'settings';
  return 'tasks';
}

export interface IslandController {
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
  const [tab, setTab] = useState<Tab>('tasks');
  const [hover, setHover] = useState(false);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [burst, setBurst] = useState<Burst | null>(null);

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

  const pump = useCallback(() => {
    if (currentRef.current) return;
    const next = queue.current.next((n) => isStale(n, snapshotRef.current));
    if (!next) return;
    currentRef.current = next;
    remaining.current = next.ttlMs;
    setCurrent(next);
    const settings = snapshotRef.current?.state.settings;
    if (next.confetti && settings && !settings.professionalMode && !reducedMotion()) {
      setBurst({ id: ++burstId.current, big: next.ttlMs > 6000 });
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
        snapshotRef.current = snap;
        setSnapshot(snap);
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
  }, [client, pump]);

  useEffect(() => {
    if (!current || current.ttlMs === 0 || hover || busyLabel) return;
    const target = current;
    const started = Date.now();
    const timer = window.setTimeout(dismiss, Math.max(0, remaining.current));
    return () => {
      window.clearTimeout(timer);
      if (currentRef.current === target) remaining.current -= Date.now() - started;
    };
  }, [current, hover, busyLabel, dismiss]);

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
    const offToggle = desktop?.onTogglePanel(() => setPanelOpen((open) => !open));
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('blur', onBlur);
      offToggle?.();
    };
  }, [dismiss]);

  useEffect(() => {
    // Only the island itself (or an open panel, so files can be dropped on it) should catch the mouse;
    // everywhere else the transparent window must let clicks through to the apps underneath.
    desktop?.setInteractive(panelOpen || hover);
    desktop?.setFocusable(panelOpen);
  }, [panelOpen, hover]);

  const openPanel = useCallback((next?: Tab) => {
    if (next) setTab(next);
    setPanelOpen(true);
  }, []);
  const closePanel = useCallback(() => setPanelOpen(false), []);
  const togglePanel = useCallback(() => setPanelOpen((open) => !open), []);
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
  const mode: IslandMode = panelOpen ? 'panel' : busyLabel || current ? 'notify' : 'collapsed';
  const mood: Mood = settings?.focusMode ? 'sleeping' : busyLabel ? 'thinking' : current ? current.mood : 'idle';

  return {
    snapshot,
    mode,
    mood,
    notification: current,
    busyLabel,
    panelOpen,
    tab,
    online,
    error,
    burst,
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
