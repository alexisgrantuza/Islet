import { useEffect, useRef } from 'preact/hooks';
import type { RefObject } from 'preact';
import { createSim, finish, poseOf, resume, step } from './islets';
import type { Arena, Say, Sim } from './islets';

/** A read that is over sooner than this has no time to play in, so the islets only come out for the slow ones. */
export const SHOW_AFTER_MS = 1100;
/** The room the window leaves beyond the islets' reach at either side. */
const WINDOW_MARGIN = 24;

export interface IsletsInput {
  /** Allowed at all: the setting is on and nothing (professional or focus mode, simple motion, reduced motion) asks for calm. */
  playful: boolean;
  /** The agent is reading something right now. */
  working: boolean;
  /** How the reading ended, once it has; a good one gets a cheer. */
  outcome?: 'done' | 'error' | undefined;
  /** Room wanted at the left of the island, for the mascot that waits beside a message. */
  leftReach?: number;
}

interface Running {
  sim: Sim;
  raf: number;
}

/** What each islet's bubble last showed, so the page is only written to when something changes. */
function sayKey(say: Say | null): string {
  if (!say) return '';
  return say.kind === 'glyph' ? `glyph:${say.glyph}` : say.kind === 'bars' ? `bars:${say.widths[0]}:${say.widths[1]}` : 'dots';
}

/**
 * Plays the islets while the agent reads. They come out after a short wait, play until the reading is over, cheer if it
 * went well, and slip back into the island. The page is moved directly, once a frame, and nothing runs when they are away.
 */
export function useIslets(rootRef: RefObject<HTMLElement | null>, input: IsletsInput): void {
  const latest = useRef(input);
  latest.current = input;
  const running = useRef<Running | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const active = input.playful && input.working;

  useEffect(() => {
    if (active) {
      if (running.current) {
        resume(running.current.sim);
        return;
      }
      if (timer.current !== undefined) return;
      timer.current = window.setTimeout(() => {
        timer.current = undefined;
        begin();
      }, SHOW_AFTER_MS);
      return;
    }
    window.clearTimeout(timer.current);
    timer.current = undefined;
    if (running.current) finish(running.current.sim, latest.current.outcome === 'done' ? 'cheer' : 'out');
  }, [active, input.outcome]);

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (running.current) cancelAnimationFrame(running.current.raf);
      running.current = null;
    },
    [],
  );

  function begin(): void {
    const root = rootRef.current;
    const layer = root?.querySelector<HTMLElement>('.islets');
    const island = root?.querySelector<HTMLElement>('.island');
    if (!root || !layer || !island || running.current) return;
    const islets = Array.from(layer.querySelectorAll<HTMLElement>('.islet')).map((el) => ({ el, body: el.querySelector<HTMLElement>('.islet-body')!, said: '', swaps: 0, beats: 0 }));

    const arena = (): Arena => ({
      width: island.offsetWidth,
      height: island.offsetHeight,
      leftReach: latest.current.leftReach ?? 0,
      maxHalf: window.innerWidth / 2 - WINDOW_MARGIN,
    });

    const sim = createSim(arena());
    const run: Running = { sim, raf: 0 };
    running.current = run;
    let last = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const a = arena();
      step(sim, dt, a);
      islets.forEach((islet, i) => {
        const pose = poseOf(sim, i, a);
        const { el, body } = islet;
        el.style.translate = `${pose.x.toFixed(1)}px ${pose.y.toFixed(1)}px`;
        body.style.scale = `${pose.sx.toFixed(3)} ${pose.sy.toFixed(3)}`;
        body.style.rotate = `${pose.rot.toFixed(1)}deg`;
        el.style.setProperty('--look', pose.look.toFixed(2));
        el.style.setProperty('--lean', String(pose.lean));
        el.toggleAttribute('data-on', pose.shown);
        el.toggleAttribute('data-front', pose.front);
        el.toggleAttribute('data-happy', pose.happy);
        const key = sayKey(pose.say);
        if (key !== islet.said) {
          const had = islet.said !== '';
          islet.said = key;
          el.toggleAttribute('data-say', Boolean(pose.say));
          if (pose.say) {
            // The kind stays on the element after the bubble closes, so what it showed does not vanish while it shrinks away.
            // `beat` flips with every new line, which is what lets a pop or a line being drawn run again.
            el.dataset.kind = pose.say.kind;
            el.dataset.beat = String(++islet.beats % 2);
            // A bubble that changes what it shows while it is open gives a small nudge, so the change is noticed.
            if (had) el.dataset.swap = String(++islet.swaps % 2);
            if (pose.say.kind === 'glyph') el.dataset.glyph = pose.say.glyph;
            if (pose.say.kind === 'bars') {
              el.style.setProperty('--w1', String(pose.say.widths[0]));
              el.style.setProperty('--w2', String(pose.say.widths[1]));
            }
          }
        }
      });
      if (layer.dataset.state !== sim.phase) layer.dataset.state = sim.phase;
      if (sim.phase === 'off') {
        for (const { el } of islets) {
          el.removeAttribute('data-on');
          el.removeAttribute('data-say');
          el.removeAttribute('data-kind');
          el.style.translate = '';
        }
        running.current = null;
        return;
      }
      run.raf = requestAnimationFrame(frame);
    };
    layer.dataset.state = sim.phase;
    run.raf = requestAnimationFrame(frame);
  }
}
