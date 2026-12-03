import { useEffect, useRef, useState } from 'preact/hooks';
import type { NotePreview, Settings } from '@islet/core';
import type { IsletClient } from './client';
import { arcPoint, followOffset, gapeFor, lookVector, probeDrag, resultLine, stepProgress, ticksBetween, titleFromName, validateFile } from './drop';
import type { DragProbe } from './drop';
import { reducedMotion } from './motion';
import { playChime } from './sound';

/**
 * Dragging a file onto the island, and what happens next:
 *
 *   over     the island opens into a card; the mascot slides toward the cursor, looks at it and opens its mouth wider the closer it gets
 *   swallow  the file flies into the mouth; gulp
 *   chew     two chews
 *   reading  a progress bar fills with the mascot riding its head, while the note is read for real
 *   done     a check and how many tasks were found
 *   error    the file could not be used, and why
 */
export type DropPhase = 'idle' | 'over' | 'swallow' | 'chew' | 'reading' | 'done' | 'error';

export interface DropState {
  phase: DropPhase;
  /** False while a file that cannot be read is held over the island. */
  readable: boolean;
  count: number;
  fileName: string;
  /** Whole percent for the label. The bar itself is drawn from a CSS variable so it moves smoothly. */
  percent: number;
  /** The result line, or the reason it failed. */
  message: string;
}

const IDLE: DropState = { phase: 'idle', readable: true, count: 1, fileName: '', percent: 0, message: '' };

/** How far the mascot may slide from the middle of the card toward the cursor. */
const FOLLOW_LIMIT = 118;
/** Where the mascot stands while it waits, measured from the top of the island. */
const OVER_Y = 86;
const OVER_SCALE = 1.3;
/** The mouth sits this far below the middle of the mascot, at scale 1. */
const MOUTH_BELOW_CENTRE = 9.5;
const CARD_HALF_WIDTH = 180;
const CARD_HEIGHT = 130;

const FLIGHT_MS = 380;
const GULP_AT_MS = 350;
const CHEW_1_MS = 560;
const CHEW_2_MS = 800;
const READING_AT_MS = 1040;
/** The bar stays up at least this long, so a note that is read instantly still shows the bar. */
const MIN_READING_MS = 900;
const DONE_MS = 1100;
/** Browsers repeat dragover every few hundred milliseconds while a drag is alive. */
const DRAG_QUIET_MS = 2500;
const ERROR_MS = 2800;

export interface FileDropOptions {
  /** The current settings, read when a sound is about to play. */
  settings: () => Settings | undefined;
  reviewPending: boolean;
  /** Called once the card has closed again. A null preview leaves any existing review alone. */
  onFinished: (preview: NotePreview | null) => void;
}

export function useFileDrop(client: IsletClient, options: FileDropOptions): DropState {
  const [state, setState] = useState<DropState>(IDLE);
  const live = useRef(state);
  const opts = useRef(options);
  opts.current = options;
  const clientRef = useRef(client);
  clientRef.current = client;

  useEffect(() => {
    const patch = (next: Partial<DropState>) => {
      live.current = { ...live.current, ...next };
      setState(live.current);
    };

    let mounted = true;
    /** Bumped to cancel whatever sequence is running. */
    let run = 0;
    let depth = 0;
    let pending: { x: number; y: number } | null = null;
    let raf = 0;
    /** A drag that is still alive keeps firing dragover; if it goes quiet the drag ended without the page being told. */
    let lastOver = 0;
    let watchdog = 0;
    const stopWatching = () => {
      window.clearInterval(watchdog);
      watchdog = 0;
    };
    const root = () => document.querySelector<HTMLElement>('.cluster');
    const vars = (values: Record<string, string>) => {
      const el = root();
      if (el) for (const [name, value] of Object.entries(values)) el.style.setProperty(name, value);
    };
    const sound = (chime: Parameters<typeof playChime>[0]) => {
      const s = opts.current.settings();
      if (s?.sound && !s.focusMode) playChime(chime, s.soundVolume);
    };
    const wait = (ms: number, mine: number) => new Promise<boolean>((resolve) => window.setTimeout(() => resolve(mounted && run === mine), ms));

    /** Where the open mouth is, in page coordinates. */
    const mouthPoint = () => {
      const r = root()?.getBoundingClientRect();
      const cx = r ? r.left + r.width / 2 : window.innerWidth / 2;
      const top = r ? r.top : 0;
      const dx = parseFloat(root()?.style.getPropertyValue('--drop-x') || '0') || 0;
      return { x: cx + dx, y: top + OVER_Y + MOUTH_BELOW_CENTRE * OVER_SCALE };
    };

    const finish = (preview: NotePreview | null) => {
      stopWatching();
      patch({ ...IDLE });
      root()?.removeAttribute('data-near');
      vars({ '--gape': '0', '--look-x': '0', '--look-y': '0', '--drop-x': '0px', '--drop-progress': '0' });
      opts.current.onFinished(preview);
    };

    const begin = (probe: DragProbe) => {
      run++;
      lastOver = performance.now();
      stopWatching();
      watchdog = window.setInterval(() => {
        if (live.current.phase !== 'over') return stopWatching();
        if (performance.now() - lastOver > DRAG_QUIET_MS) {
          depth = 0;
          run++;
          finish(null);
        }
      }, 500);
      patch({ phase: 'over', readable: probe.readable, count: probe.count, fileName: '', percent: 0, message: '' });
      vars({ '--drop-x': '0px', '--look-x': '0', '--look-y': '0', '--gape': probe.readable ? '0.25' : '0.05', '--drop-progress': '0' });
      sound('open');
    };

    const follow = () => {
      raf = 0;
      const point = pending;
      const el = root();
      if (!point || !el || live.current.phase !== 'over') return;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const offset = followOffset(point.x, cx, FOLLOW_LIMIT);
      const mascot = { x: cx + offset, y: r.top + OVER_Y };
      const dx = point.x - mascot.x;
      const dy = point.y - mascot.y;
      const readable = live.current.readable;
      const look = lookVector(dx, dy);
      vars({
        '--drop-x': `${offset}px`,
        // A file that cannot be read makes it look away instead of toward the cursor.
        '--look-x': String(readable ? look.x : -look.x),
        '--look-y': String(readable ? look.y : 0),
        '--gape': String(readable ? gapeFor(Math.hypot(dx, dy)) : 0.05),
      });
      const near = Math.abs(point.x - cx) <= CARD_HALF_WIDTH + 16 && point.y <= r.top + CARD_HEIGHT + 24;
      el.toggleAttribute('data-near', near);
    };

    const onEnter = (event: DragEvent) => {
      const probe = probeDrag(event.dataTransfer?.types, event.dataTransfer?.items);
      if (!probe.files) return;
      event.preventDefault();
      lastOver = performance.now();
      // A drag that arrives while a file is being processed is ignored, and must not leave the count out of step for the next one.
      if (live.current.phase === 'idle') {
        depth = 1;
        begin(probe);
      } else if (live.current.phase === 'over') {
        depth++;
      }
    };

    const onOver = (event: DragEvent) => {
      const probe = probeDrag(event.dataTransfer?.types, event.dataTransfer?.items);
      if (!probe.files) return;
      // Without this the browser would open the file instead of handing it over.
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      lastOver = performance.now();
      if (live.current.phase !== 'over') return;
      pending = { x: event.clientX, y: event.clientY };
      if (!raf) raf = requestAnimationFrame(follow);
    };

    const onLeave = (event: DragEvent) => {
      if (live.current.phase !== 'over') return;
      depth--;
      // Leaving the window altogether reports a null target; moving between elements inside it does not.
      if (depth <= 0 || (event.relatedTarget === null && event.clientX <= 0 && event.clientY <= 0)) {
        depth = 0;
        run++;
        finish(null);
      }
    };

    const onDrop = (event: DragEvent) => {
      const probe = probeDrag(event.dataTransfer?.types, event.dataTransfer?.items);
      if (!probe.files) return;
      event.preventDefault();
      depth = 0;
      stopWatching();
      if (live.current.phase !== 'over') return;
      const file = event.dataTransfer?.files?.[0];
      const point = { x: event.clientX, y: event.clientY };
      if (!file) {
        run++;
        finish(null);
        return;
      }
      if (opts.current.reviewPending || clientRef.current.snapshot()?.runtime.agentBusy) {
        void refuse(file.name, 'Finish your current review in Notes before dropping another file.');
        return;
      }
      const verdict = validateFile(file);
      if (!verdict.ok) void refuse(file.name, verdict.reason);
      else void swallow(file, point);
    };

    /** The file is no use: the mascot shakes its head, says why, and the card closes. */
    const refuse = async (name: string, reason: string) => {
      const mine = ++run;
      patch({ phase: 'error', fileName: name, message: reason });
      vars({ '--gape': '0', '--look-x': '0', '--look-y': '0' });
      sound('alert');
      if (await wait(ERROR_MS, mine)) finish(null);
    };

    const swallow = async (file: File, point: { x: number; y: number }) => {
      const mine = ++run;
      const alive = () => mounted && run === mine;
      const calm = reducedMotion();
      patch({ phase: 'swallow', fileName: file.name, percent: 0, message: '' });

      // The real work starts now and runs while the animation plays.
      let finished = false;
      const reading = file.text()
        .then((text) => clientRef.current.previewNote({ title: titleFromName(file.name), text, source: 'file', fileName: file.name }))
        .then(
          (preview) => ({ preview }),
          (error: unknown) => ({ error: error instanceof Error ? error : new Error(String(error)) }),
        )
        .finally(() => { finished = true; });

      const el = root();
      const fx = el?.querySelector<HTMLElement>('.mascot-slot .mascot-fx');
      const mouth = mouthPoint();
      const look = lookVector(point.x - mouth.x, point.y - mouth.y);
      vars({ '--gape': '1', '--look-x': String(look.x), '--look-y': String(look.y) });

      if (!calm) {
        const chip = makeChip(file.name, point);
        const flight = chip.animate(chipFrames(point, mouth), { duration: FLIGHT_MS, easing: 'linear', fill: 'forwards' });
        void flight.finished.then(() => chip.remove(), () => chip.remove());
        if (!(await wait(GULP_AT_MS, mine))) return chip.remove();
        sound('gulp');
        vars({ '--gape': '0.02', '--look-x': '0', '--look-y': '0' });
        fx?.animate(
          [
            { transform: 'scale(1, 1)' },
            { transform: 'scale(1.12, 0.84)', offset: 0.18 },
            { transform: 'scale(0.94, 1.1)', offset: 0.45 },
            { transform: 'scale(1.03, 0.98)', offset: 0.75 },
            { transform: 'scale(1, 1)' },
          ],
          { duration: 460, easing: 'ease-out' },
        );
        patch({ phase: 'chew' });
        const chew = () => {
          vars({ '--gape': '0.22' });
          window.setTimeout(() => alive() && vars({ '--gape': '0.02' }), 110);
          fx?.animate([{ transform: 'scale(1, 1)' }, { transform: 'scale(1.05, 0.93)', offset: 0.4 }, { transform: 'scale(1, 1)' }], { duration: 240, easing: 'ease-in-out' });
        };
        if (!(await wait(CHEW_1_MS - GULP_AT_MS, mine))) return;
        chew();
        if (!(await wait(CHEW_2_MS - CHEW_1_MS, mine))) return;
        chew();
        if (!(await wait(READING_AT_MS - CHEW_2_MS, mine))) return;
      }

      // Reading: the bar fills while the note is really being read, and the mascot rides its head.
      patch({ phase: 'reading', percent: 0 });
      vars({ '--gape': '0', '--drop-progress': '0' });
      let progress = 0;
      let last = performance.now();
      const started = last;
      await new Promise<void>((resolve) => {
        const frame = (now: number) => {
          if (!alive()) return resolve();
          const dt = Math.min(0.1, (now - last) / 1000);
          last = now;
          const next = stepProgress(progress, dt, finished && now - started >= MIN_READING_MS);
          for (let i = 0; i < ticksBetween(progress, next); i++) sound('tick');
          progress = next;
          vars({ '--drop-progress': String(progress) });
          const percent = Math.floor(progress * 100);
          if (percent !== live.current.percent) patch({ percent });
          if (progress >= 1) return resolve();
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
      if (!alive()) return;

      const result = await reading;
      if ('error' in result) {
        patch({ phase: 'error', message: friendly(result.error) });
        sound('alert');
        if (await wait(ERROR_MS, mine)) finish(null);
        return;
      }
      const { preview } = result;
      patch({ phase: 'done', percent: 100, message: resultLine(preview.tasks.length, preview.duplicates) });
      sound('done');
      if (await wait(DONE_MS, mine)) finish(preview);
    };

    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      mounted = false;
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
      if (raf) cancelAnimationFrame(raf);
      stopWatching();
    };
  }, []);

  return state;
}

function friendly(error: Error): string {
  const text = error.message.replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 120) : 'Something went wrong while reading that file.';
}

const FILE_GLYPH =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>';

/** A small label standing in for the file while it is in the air. It is the only thing that leaves the island's own layers. */
function makeChip(name: string, at: { x: number; y: number }): HTMLElement {
  const chip = document.createElement('div');
  chip.className = 'drop-chip';
  chip.setAttribute('aria-hidden', 'true');
  chip.innerHTML = FILE_GLYPH;
  const label = document.createElement('span');
  label.textContent = name;
  chip.appendChild(label);
  chip.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
  document.body.appendChild(chip);
  return chip;
}

/** The flight: an arc into the mouth that speeds up, shrinking and turning as it goes, so the file is sucked in. */
function chipFrames(from: { x: number; y: number }, to: { x: number; y: number }): Keyframe[] {
  const steps = 16;
  const frames: Keyframe[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = Math.pow(t, 2.1);
    const p = arcPoint(from, to, u);
    const scale = 1 - 0.86 * Math.pow(t, 1.5);
    frames.push({
      offset: t,
      transform: `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) rotate(${-14 * t}deg) scale(${scale})`,
      opacity: t < 0.82 ? 1 : 1 - (t - 0.82) / 0.18,
    });
  }
  return frames;
}
