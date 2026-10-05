import { useEffect, useRef, useState } from 'preact/hooks';
import type { IslandNotification } from '@islet/core';
import type { IsletClient } from '../client';
import type { IslandController } from '../controller';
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

  const width = WIDTH[c.mode];
  const height = c.mode === 'collapsed' ? COLLAPSED_HEIGHT : c.mode === 'notify' ? noticeHeight : Math.min(PANEL_HEIGHT, viewportHeight - 24);

  return (
    <div
      class="cluster"
      data-mode={c.mode}
      data-mood={c.mood}
      data-calm={calm ? 'true' : undefined}
      style={{ '--w': `${width}px`, '--h': `${height}px` }}
    >
    <div class="island" onPointerEnter={() => c.setHover(true)} onPointerLeave={() => c.setHover(false)}>

      <Pill c={c} />

      <div class="view view-notify" inert={c.mode !== 'notify'} aria-hidden={c.mode !== 'notify'}>
        <div class="notify-measure" ref={measure}>
          {content?.type === 'busy' && <Busy label={content.label} />}
          {content?.type === 'notice' && <Notice c={c} n={content.n} />}
        </div>
      </div>

      <div class="view view-panel" inert={c.mode !== 'panel'} aria-hidden={c.mode !== 'panel'}>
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
          <Mascot mood={c.busyLabel ? 'thinking' : c.mood} stage={stage} size={64} calm={calm} label="Islet" />
        </div>
      </div>
    </div>
    </div>
  );
}

function Pill({ c }: { c: IslandController }) {
  const d = c.snapshot?.derived;
  const asleep = c.snapshot?.state.settings.focusMode;
  return (
    <button
      type="button"
      class="view view-collapsed pill"
      onClick={c.togglePanel}
      aria-label={`Open Islet. Level ${d?.level ?? 1}${d && d.streakDays > 0 ? `, ${d.streakDays} day streak` : ''}`}
      aria-expanded={c.panelOpen}
      inert={c.mode !== 'collapsed'}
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
