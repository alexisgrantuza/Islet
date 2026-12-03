import { useEffect, useRef, useState } from 'preact/hooks';
import { formatFocusTime, timedFocus } from '@islet/core';
import type { FocusSession, IslandNotification } from '@islet/core';
import { useFocusRemaining } from '../useFocusRemaining';
import './timer-pill.css';
import type { IsletClient } from '../client';
import type { IslandController } from '../controller';
import { useChoreography } from '../choreography';
import { desktop } from '../desktop';
import { regionsFor } from '../regions';
import { useIslets } from '../useIslets';
import { Mascot } from '../mascot/Mascot';
import { reducedMotion, useTypewriter } from '../motion';
import type { DropState } from '../useFileDrop';
import { CheckIcon, FlameIcon } from './icons';
import { Islets } from './Islets';
import { Panel } from './Panel';

const WIDTH = { collapsed: 188, notify: 352, panel: 444, drop: 360 } as const;
/** The pill when dozing: just the mascot. */
const DROWSY_WIDTH = 64;
const COLLAPSED_HEIGHT = 40;
const PANEL_HEIGHT = 596;
const DROP_HEIGHT = 130;
/** The mascot waits beside a message, this far past the island's left edge; the islets make room for it. */
const NOTICE_MASCOT_REACH = 84;

type Content = { type: 'busy'; label: string } | { type: 'notice'; n: IslandNotification };

export function Island({ c, client }: { c: IslandController; client: IsletClient }) {
  const snapshot = c.snapshot;
  const calm = snapshot?.state.settings.professionalMode ?? false;
  const stage = snapshot?.derived.stage ?? 1;

  const root = useRef<HTMLDivElement>(null);
  const { shown, slot, fx } = useChoreography(c.mode, root, snapshot?.state.settings.motion ?? 'random', c.idle !== 'awake');
  /** Only a resting pill dozes or hides; anything else is awake by definition. */
  const resting = shown === 'collapsed' && slot === 'pill' && !fx && c.mode === 'collapsed';
  const idle = resting ? c.idle : 'awake';
  const measure = useRef<HTMLDivElement>(null);
  const [noticeHeight, setNoticeHeight] = useState(92);
  const [viewportHeight, setViewportHeight] = useState(window.innerHeight);
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth);
  const lastContent = useRef<Content | null>(null);
  // Defer the tab trees, connections and form state until the first open. Keep drafts on later closes.
  const panelRequested = useRef(false);
  if (c.panelOpen) panelRequested.current = true;

  useEffect(() => {
    const el = measure.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setNoticeHeight(Math.ceil(el.getBoundingClientRect().height)));
    observer.observe(el);
    const onResize = () => {
      setViewportHeight(window.innerHeight);
      setViewportWidth(window.innerWidth);
    };
    window.addEventListener('resize', onResize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const live: Content | null = c.busyLabel ? { type: 'busy', label: c.busyLabel } : c.notification ? { type: 'notice', n: c.notification } : null;
  if (live) lastContent.current = live;
  const content = live ?? lastContent.current;

  const width = idle !== 'awake' ? DROWSY_WIDTH : WIDTH[shown];
  const height =
    shown === 'collapsed' ? COLLAPSED_HEIGHT : shown === 'notify' ? noticeHeight : shown === 'drop' ? DROP_HEIGHT : Math.min(PANEL_HEIGHT, viewportHeight - 24);
  // Tell the desktop window where the island is, so it catches the mouse (and files dragged from other apps) there and only there.
  useEffect(() => {
    desktop?.setRegions(
      regionsFor({ viewportWidth, top: desktop.platform === 'win32' ? 8 : 0, mode: shown, slot, width, height, away: idle === 'away' }),
    );
  }, [viewportWidth, shown, slot, width, height, idle]);

  const phase = c.drop.phase;
  // The mouth, eyes and arms answer to the cursor only while the mascot is being fed.
  const feeding = phase === 'over' || phase === 'swallow' || phase === 'chew';

  // While a note is being read the islets come out to play, unless the person would rather they did not: switched off,
  // professional or focus mode, simple motion, or a system that asks for less movement.
  const settings = snapshot?.state.settings;
  const session = snapshot?.state.focus.current;
  const timer = session?.status === 'running' || session?.status === 'paused' ? session : null;
  const playful = Boolean(settings?.islets) && !calm && !settings?.focusMode && !(snapshot && timedFocus(snapshot.state.focus)) && settings?.motion !== 'simple' && !reducedMotion();
  useIslets(root, {
    playful,
    working: phase === 'reading' || (Boolean(c.busyLabel) && (shown === 'notify' || shown === 'panel')),
    outcome: !playful ? undefined : phase === 'error' ? 'error' : 'done',
    leftReach: shown === 'notify' ? NOTICE_MASCOT_REACH : 0,
  });

  return (
    <div
      class="cluster"
      ref={root}
      data-mode={shown}
      data-timer={timer?.status === 'paused' ? 'paused' : timer?.kind}
      data-slot={slot}
      data-fx={fx ?? undefined}
      data-idle={idle !== 'awake' ? idle : undefined}
      data-drop={phase !== 'idle' ? phase : undefined}
      data-gape={feeding ? 'true' : undefined}
      data-refuse={phase === 'over' && !c.drop.readable ? 'true' : undefined}
      data-mood={c.mood}
      data-calm={calm ? 'true' : undefined}
      style={{ '--w': `${width}px`, '--h': `${height}px` }}
    >
    {/* A strip along the top edge that wakes a hidden island; the island itself is mostly off-screen. */}
    <div class="wake-zone" onPointerEnter={() => c.setHover(true)} onPointerLeave={() => c.setHover(false)} aria-hidden="true" />
    <Liquid />
    <Islets />
    <div class="island" onPointerEnter={() => c.setHover(true)} onPointerLeave={() => c.setHover(false)}>

      {timer
        ? <TimerPill c={c} client={client} session={timer} inert={shown !== 'collapsed'} />
        : <Pill c={c} inert={shown !== 'collapsed'} />}

      <div class="view view-notify" inert={shown !== 'notify'} aria-hidden={shown !== 'notify'}>
        <div class="notify-measure" ref={measure}>
          {content?.type === 'busy' && <Busy label={content.label} />}
          {content?.type === 'notice' && <Notice c={c} n={content.n} />}
        </div>
      </div>

      <div class="view view-drop" inert={shown !== 'drop'} aria-hidden={shown !== 'drop'}>
        <DropCard drop={c.drop} />
      </div>

      <div class="view view-panel" inert={shown !== 'panel'} aria-hidden={shown !== 'panel'}>
        {panelRequested.current && snapshot && <Panel c={c} client={client} snapshot={snapshot} />}
      </div>

      <div class="sr-only" role="status" aria-live={c.notification && c.notification.priority >= 2 ? 'assertive' : 'polite'}>
        {phase !== 'idle'
          ? dropAnnouncement(c.drop)
          : c.busyLabel ?? (c.notification ? `${c.notification.text}${c.notification.xp !== undefined ? ` Plus ${c.notification.xp} experience points.` : ''}` : '')}
      </div>
    </div>

    {/* One mascot for every mode. It rests inside the pill, hops out beside the island for a message, and docks into the panel header. */}
    <div class="mascot-slot" onPointerEnter={() => c.setHover(true)} onPointerLeave={() => c.setHover(false)}>
      <div class="mascot-x">
        <div class="mascot-y">
          <div class="mascot-fx">
            <Mascot mood={phase !== 'idle' ? c.mood : c.busyLabel ? 'thinking' : c.mood} stage={stage} size={64} calm={calm} label="Islet" />
          </div>
        </div>
      </div>
    </div>
    <ImpactLayer />
    </div>
  );
}

function TimerPill({ c, session, inert, client }: {
  c: IslandController; session: FocusSession; inert: boolean; client: IsletClient;
}) {
  const remaining = useFocusRemaining(session, !inert);
  const [pending, setPending] = useState(false);
  const running = session.status === 'running';
  const label = session.kind === 'break' ? 'Break' : 'Focus';
  const unsaved = c.snapshot?.runtime.saveFailed;
  const title = session.taskTitle ? `${label} · ${session.taskTitle}` : label;
  const toggle = async () => {
    if (pending) return;
    setPending(true);
    try {
      await client.focus({ type: running ? 'pause' : 'resume', id: session.id });
    } catch (error) {
      c.report(error);
      c.openPanel('tasks');
    } finally {
      setPending(false);
    }
  };
  return (
    <div class="view view-collapsed timer-pill" inert={inert}>
      <button type="button" class="pill timer-open" onClick={() => c.openPanel('tasks')}
        title={title} aria-label={`Open ${title}. ${formatFocusTime(remaining)} remaining${unsaved ? '. Unsaved changes' : ''}`}>
        <span class="pill-countdown">{formatFocusTime(remaining)}</span>
        <span class="timer-meta">
          <span data-unsaved={unsaved || undefined}>{unsaved ? 'Unsaved' : running ? label : 'Paused'}</span>
          <span class="pill-bar"><i style={{ width: `${100 * (1 - remaining / session.durationMs)}%` }} /></span>
        </span>
      </button>
      <button type="button" class="timer-toggle" disabled={pending} aria-label={running ? 'Pause timer' : 'Resume timer'} onClick={toggle}>
        <span class={running ? 'timer-pause' : 'timer-play'} aria-hidden="true" />
      </button>
    </div>
  );
}

function Pill({ c, inert }: { c: IslandController; inert: boolean }) {
  const d = c.snapshot?.derived;
  const asleep = c.snapshot?.state.settings.focusMode;
  const unsaved = c.snapshot?.runtime.saveFailed;
  return (
    <button
      type="button"
      class="view view-collapsed pill"
      onClick={c.togglePanel}
      aria-label={unsaved ? 'Open Islet. Unsaved changes' : `Open Islet. Level ${d?.level ?? 1}${d && d.streakDays > 0 ? `, ${d.streakDays} day streak` : ''}`}
      aria-expanded={c.panelOpen}
      inert={inert}
    >
      <span class="pill-level" data-unsaved={unsaved || undefined}>{unsaved ? 'Unsaved' : asleep ? 'Focus' : `Lv ${d?.level ?? 1}`}</span>
      {c.unread > 0 && (
        <span class="pill-unread" aria-label={`${c.unread} missed`}>
          {c.unread > 9 ? '9+' : c.unread}
        </span>
      )}
      <span class="pill-bar" aria-hidden="true">
        <i style={{ width: `${Math.round((d?.levelProgress.fraction ?? 0) * 100)}%` }} />
      </span>
      {d && d.streakDays > 0 && (
        <span class="pill-streak" data-risk={d.streakAtRisk || undefined}>
          <FlameIcon size={13} />
          {d.streakDays}
        </span>
      )}
    </button>
  );
}

function Busy({ label }: { label: string }) {
  return (
    <div class="notice notice-busy">
      <div class="notice-row">
        <div class="busy-text">
          <span>{label}</span>
          <span class="busy-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </div>
      </div>
    </div>
  );
}

function Notice({ c, n }: { c: IslandController; n: IslandNotification }) {
  const typed = useTypewriter(n.text);
  return (
    <div class={`notice kind-${n.kind}`}>
      <div class="notice-row">
        <button
          type="button"
          class="notice-text"
          onClick={() => c.openFor(n)}
          aria-label={`${n.text}${n.xp !== undefined ? ` Plus ${n.xp} experience points.` : ''} Open Islet.`}
        >
          <span class="typed">
            <span class="typed-ghost">{n.text}</span>
            <span class="typed-live" aria-hidden="true">
              {typed}
            </span>
          </span>
        </button>
        {n.xp !== undefined && (
          <span class="xp-chip" key={`xp-${n.id}`}>
            +{n.xp} XP
          </span>
        )}
      </div>
      {n.actions.length > 0 && (
        <div class="notice-actions">
          {n.actions.map((a) => (
            <button key={a.id} type="button" class={`btn ${a.intent === 'primary' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => c.runAction(n, a)}>
              {a.label}
            </button>
          ))}
        </div>
      )}
      {n.ttlMs > 0 && <span class="ttl" key={`ttl-${n.id}`} style={{ animationDuration: `${n.ttlMs}ms` }} />}
    </div>
  );
}

/**
 * While the mascot leaves or returns, the pill is drawn here instead of by the island. A blob that travels with the mascot
 * is blurred together with the pill and then thresholded, so the two stretch a neck of liquid between them and let go.
 */
function Liquid() {
  return (
    <div class="goo" aria-hidden="true">
      <svg width="0" height="0" focusable="false">
        <defs>
          <filter id="islet-goo" x="-30%" y="-120%" width="160%" height="340%" color-interpolation-filters="sRGB">
            <feGaussianBlur in="SourceGraphic" stdDeviation="6.5" result="blur" />
            <feColorMatrix in="blur" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -11" />
          </filter>
        </defs>
      </svg>
      <div class="goo-field">
        <div class="goo-pill" />
        <div class="mascot-slot goo-slot">
          <div class="mascot-x">
            <div class="mascot-y">
              <i class="goo-blob" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Slash, crack and shard layers used by the entrance effects. Everything is hidden until an animation plays it. */
function ImpactLayer() {
  const cracks = [
    'M-92 20 L-80 14 L-71 18 L-58 6',
    'M-92 20 L-82 27 L-73 24 L-61 35',
    'M-92 20 L-86 8 L-88 -4',
    'M-92 20 L-87 32 L-91 44',
    'M-92 20 L-76 21 L-63 23 L-49 17',
  ];
  return (
    <div class="fx-layer" aria-hidden="true">
      <svg class="fx-slash" width="200" height="80" viewBox="-100 -12 200 80">
        <path d="M-98 -8 Q-64 18 -36 52" pathLength="1" />
      </svg>
      <div class="fx-slit" />
      <svg class="fx-cracks" width="200" height="80" viewBox="-100 -12 200 80">
        {cracks.map((d) => (
          <path key={d} d={d} pathLength="1" />
        ))}
      </svg>
      <div class="fx-flash" />
      <div class="fx-shards">
        {Array.from({ length: 7 }, (_, i) => (
          <i key={i} />
        ))}
      </div>
    </div>
  );
}

function dropAnnouncement(drop: DropState): string {
  switch (drop.phase) {
    case 'over':
      return drop.readable ? 'Drop the file to have it read.' : 'Only text files can be read.';
    case 'swallow':
    case 'chew':
      return `Taking ${drop.fileName}.`;
    case 'reading':
      return `Reading ${drop.fileName}.`;
    default:
      return drop.message;
  }
}

/** The card that opens while a file is held over the island, then reads it. The mascot is not part of it; it lives in its own layer. */
function DropCard({ drop }: { drop: DropState }) {
  // The card closes after the sequence ends, so it keeps showing the last thing it said while it shrinks.
  const last = useRef(drop);
  if (drop.phase !== 'idle') last.current = drop;
  const shown = last.current;
  const phase = shown.phase === 'idle' ? 'over' : shown.phase;
  const hiding = phase === 'swallow' || phase === 'chew';
  return (
    <div class="drop-card" data-phase={hiding ? 'swallow' : phase} data-readable={shown.readable ? undefined : 'false'}>
      <svg class="drop-ring" aria-hidden="true" focusable="false">
        <rect x="0.75" y="0.75" rx="23" ry="23" />
      </svg>
      <div class="drop-layer drop-over">
        <strong>{shown.readable ? (shown.count > 1 ? 'Drop to read the first one' : 'Drop it here') : 'Text files only, for now'}</strong>
        <small>{shown.readable ? 'I will pull the tasks out of it' : 'A .txt or .md file works best'}</small>
      </div>
      <div class="drop-layer drop-reading">
        <span class="drop-name">Reading {shown.fileName}</span>
        <span class="drop-pct">{shown.percent}%</span>
        <div class="drop-bar">
          <i />
        </div>
      </div>
      <div class="drop-layer drop-result">
        <span class="drop-check">
          <CheckIcon size={12} />
        </span>
        <strong>{shown.message}</strong>
      </div>
      <div class="drop-layer drop-error">
        <strong>Could not use that</strong>
        <small>{shown.message}</small>
      </div>
    </div>
  );
}
