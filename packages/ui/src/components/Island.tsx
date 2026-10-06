import { useEffect, useRef, useState } from 'preact/hooks';
import type { IslandNotification } from '@islet/core';
import type { IsletClient } from '../client';
import type { IslandController } from '../controller';
import { useChoreography } from '../choreography';
import { lensMapUrl } from '../lens-map';
import { Mascot } from '../mascot/Mascot';
import { useTypewriter } from '../motion';
import { FlameIcon } from './icons';
import { Panel } from './Panel';

const WIDTH = { collapsed: 188, notify: 352, panel: 444 } as const;
const COLLAPSED_HEIGHT = 40;
const PANEL_HEIGHT = 596;

type Content = { type: 'busy'; label: string } | { type: 'notice'; n: IslandNotification };

export function Island({ c, client }: { c: IslandController; client: IsletClient }) {
  const snapshot = c.snapshot;
  const calm = snapshot?.state.settings.professionalMode ?? false;
  const stage = snapshot?.derived.stage ?? 1;

  const root = useRef<HTMLDivElement>(null);
  const { shown, slot, fx, glass } = useChoreography(c.mode, root);
  const measure = useRef<HTMLDivElement>(null);
  const [noticeHeight, setNoticeHeight] = useState(92);
  const [viewportHeight, setViewportHeight] = useState(window.innerHeight);
  const lastContent = useRef<Content | null>(null);

  useEffect(() => {
    const el = measure.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setNoticeHeight(Math.ceil(el.getBoundingClientRect().height)));
    observer.observe(el);
    const onResize = () => setViewportHeight(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const live: Content | null = c.busyLabel ? { type: 'busy', label: c.busyLabel } : c.notification ? { type: 'notice', n: c.notification } : null;
  if (live) lastContent.current = live;
  const content = live ?? lastContent.current;

  const width = WIDTH[shown];
  const height = shown === 'collapsed' ? COLLAPSED_HEIGHT : shown === 'notify' ? noticeHeight : Math.min(PANEL_HEIGHT, viewportHeight - 24);

  return (
    <div
      class="cluster"
      ref={root}
      data-mode={shown}
      data-slot={slot}
      data-fx={fx ?? undefined}
      data-glass={glass ? 'true' : undefined}
      data-mood={c.mood}
      data-calm={calm ? 'true' : undefined}
      style={{ '--w': `${width}px`, '--h': `${height}px` }}
    >
    <Liquid />
    <LensDefs />
    <div class="island" onPointerEnter={() => c.setHover(true)} onPointerLeave={() => c.setHover(false)}>

      <Pill c={c} inert={shown !== 'collapsed'} />

      <div class="view view-notify" inert={shown !== 'notify'} aria-hidden={shown !== 'notify'}>
        <div class="notify-measure" ref={measure}>
          {content?.type === 'busy' && <Busy label={content.label} />}
          {content?.type === 'notice' && <Notice c={c} n={content.n} />}
        </div>
      </div>

      <div class="view view-panel" inert={shown !== 'panel'} aria-hidden={shown !== 'panel'}>
        {snapshot && <Panel c={c} client={client} snapshot={snapshot} />}
      </div>

      <div class="sr-only" role="status" aria-live={c.notification && c.notification.priority >= 2 ? 'assertive' : 'polite'}>
        {c.busyLabel ?? (c.notification ? `${c.notification.text}${c.notification.xp !== undefined ? ` Plus ${c.notification.xp} experience points.` : ''}` : '')}
      </div>
    </div>

    {/* One mascot for every mode. It rests inside the pill, hops out beside the island for a message, and docks into the panel header. */}
    <div class="mascot-slot" onPointerEnter={() => c.setHover(true)} onPointerLeave={() => c.setHover(false)}>
      <div class="mascot-x">
        <div class="mascot-y">
          <div class="mascot-fx">
            <Mascot mood={c.busyLabel ? 'thinking' : c.mood} stage={stage} size={64} calm={calm} label="Islet" />
          </div>
        </div>
      </div>
    </div>
    <div class="mascot-slot lens-slot" aria-hidden="true">
      <div class="mascot-x">
        <div class="mascot-y">
          <i class="lens" />
        </div>
      </div>
    </div>
    <ImpactLayer />
    </div>
  );
}

function Pill({ c, inert }: { c: IslandController; inert: boolean }) {
  const d = c.snapshot?.derived;
  const asleep = c.snapshot?.state.settings.focusMode;
  return (
    <button
      type="button"
      class="view view-collapsed pill"
      onClick={c.togglePanel}
      aria-label={`Open Islet. Level ${d?.level ?? 1}${d && d.streakDays > 0 ? `, ${d.streakDays} day streak` : ''}`}
      aria-expanded={c.panelOpen}
      inert={inert}
    >
      <span class="pill-level">{asleep ? 'Focus' : `Lv ${d?.level ?? 1}`}</span>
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

const LENS_MAP = lensMapUrl();

/**
 * The glass lens is a backdrop filter. The picture behind it is pulled toward its centre by a displacement map, with the red,
 * green and blue channels pulled by slightly different amounts so the rim splits light the way thick glass does.
 */
export function LensDefs() {
  const channel = (name: string, scale: number, row: string) => (
    <>
      <feDisplacementMap in="SourceGraphic" in2="map" scale={scale} xChannelSelector="R" yChannelSelector="G" result={`d${name}`} />
      <feColorMatrix in={`d${name}`} type="matrix" values={row} result={name} />
    </>
  );
  return (
    <svg class="lens-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter id="islet-lens" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
          <feImage href={LENS_MAP} x="0" y="0" width="88" height="88" preserveAspectRatio="none" result="map" />
          {channel('r', 24, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0')}
          {channel('g', 20, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0')}
          {channel('b', 16, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0')}
          <feBlend in="r" in2="g" mode="screen" result="rg" />
          <feBlend in="rg" in2="b" mode="screen" />
        </filter>
      </defs>
    </svg>
  );
}
