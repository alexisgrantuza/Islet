import { useEffect, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import type { IslandMode } from './controller';
import { reducedMotion } from './motion';

/** Where the mascot is. `near` and `strike` are only used while it re-enters the pill. */
export type Slot = 'pill' | 'near' | 'strike' | 'side' | 'dock';
/** The effect that is playing, if any. While one plays the pill is drawn by the liquid layer. */
export type Fx = 'leaving' | 'suck' | 'slash' | 'punch';
export type EnterStyle = 'suck' | 'slash' | 'punch';

export interface View {
  /** The island shape on screen. It trails the controller so the mascot can finish its part first. */
  shown: IslandMode;
  slot: Slot;
  fx: Fx | null;
  /** The pill turns to glass while the mascot is being pulled out of it. */
  glass: boolean;
}

/** The pill stretches and lets go of the mascot before it opens. */
const LEAVE_EXPAND_MS = 520;
/** The pill is glass until the lens has let go of the mascot, then settles back to black. */
const GLASS_MS = 400;
/** A short wait before re-entering, so a queued message can take over without a hop out and in. */
const DWELL_MS = 450;
/** Time for the island to fold back into a pill and the mascot to reach the front of it. */
const ARRIVE_MS = 420;

const STYLES: EnterStyle[] = ['suck', 'slash', 'punch'];

const slotFor = (mode: IslandMode): Slot => (mode === 'panel' ? 'dock' : mode === 'notify' ? 'side' : 'pill');

let lastStyle: EnterStyle | null = null;
function pickStyle(): EnterStyle {
  const forced = new URLSearchParams(location.search).get('enter');
  if (forced && (STYLES as string[]).includes(forced)) return forced as EnterStyle;
  const options = STYLES.filter((s) => s !== lastStyle);
  lastStyle = options[Math.floor(Math.random() * options.length)]!;
  return lastStyle;
}

export function useChoreography(target: IslandMode, rootRef: RefObject<HTMLElement | null>): View {
  const [view, setView] = useState<View>({ shown: target, slot: slotFor(target), fx: null, glass: false });
  const viewRef = useRef(view);
  viewRef.current = view;
  const timers = useRef<number[]>([]);
  const animations = useRef<Animation[]>([]);

  useEffect(() => {
    const clear = () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      timers.current = [];
      animations.current.forEach((a) => a.cancel());
      animations.current = [];
    };
    clear();

    const root = rootRef.current;
    const set = (next: Partial<View>) => setView((prev) => ({ ...prev, ...next }));
    const at = (ms: number, fn: () => void) => void timers.current.push(window.setTimeout(fn, ms));
    const play = (el: Element | null, keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
      if (el) animations.current.push(el.animate(keyframes, options));
    };
    const parts = () => ({
      root: root!,
      pill: root!.querySelector('.goo-pill'),
      label: root!.querySelector('.pill'),
      fx: root!.querySelector('.mascot-fx'),
      island: root!.querySelector('.island'),
      lens: root!.querySelector('.lens'),
    });

    const current = viewRef.current;

    if (reducedMotion() || !root || typeof root.animate !== 'function') {
      set({ shown: target, slot: slotFor(target), fx: null, glass: false });
    } else if (target === 'panel') {
      set({ shown: 'panel', slot: 'dock', fx: null, glass: false });
    } else if (target === 'notify') {
      if (current.shown === 'collapsed' && current.slot === 'pill') {
        set({ fx: 'leaving', slot: 'side', glass: true });
        leave(parts(), play);
        at(GLASS_MS, () => set({ glass: false }));
        at(LEAVE_EXPAND_MS, () => set({ shown: 'notify' }));
        at(LEAVE_EXPAND_MS + 420, () => set({ fx: null }));
      } else {
        set({ shown: 'notify', slot: 'side', fx: null, glass: false });
      }
    } else if (current.shown === 'notify') {
      at(DWELL_MS, () => {
        const style = pickStyle();
        set({ shown: 'collapsed', slot: 'near' });
        at(ARRIVE_MS, () => {
          set({ fx: style });
          ENTER[style](parts(), play, at, set);
        });
      });
    } else {
      set({ shown: 'collapsed', slot: 'pill', fx: null, glass: false });
    }
    return clear;
  }, [target, rootRef]);

  return view;
}

type Parts = { root: HTMLElement; pill: Element | null; label: Element | null; fx: Element | null; island: Element | null; lens: Element | null };
type Play = (el: Element | null, keyframes: Keyframe[], options: KeyframeAnimationOptions) => void;
type At = (ms: number, fn: () => void) => void;
type Set = (next: Partial<View>) => void;

/** Keyframes that squash and stretch the pill, pinned at its right edge. `k` scales how far the label follows. */
function jelly(steps: Array<[offset: number, sx: number, sy: number]>, k = 1): Keyframe[] {
  return steps.map(([offset, sx, sy]) => ({ offset, transform: `scale(${1 + (sx - 1) * k}, ${1 + (sy - 1) * k})` }));
}
function squash(p: Parts, play: Play, steps: Array<[number, number, number]>, duration: number, delay = 0) {
  const options = { duration, delay, easing: 'ease-in-out' };
  play(p.pill, jelly(steps), { ...options });
  play(p.label, jelly(steps, 0.35), { ...options });
}

/**
 * Leaving. A glass lens forms around the mascot inside the pill, bends the edge of the pill as it is pulled through, grows
 * as the mascot grows, lets go and pops. The pill is glass while this happens and settles back to black afterwards.
 */
function leave(p: Parts, play: Play) {
  // The pill is tugged toward the mascot from its left edge, then wobbles back.
  const tug: Array<[number, string]> = [
    [0, '1 1'],
    [0.12, '1.04 0.99'],
    [0.38, '1.15 0.94'],
    [0.5, '1.17 0.93'],
    [0.64, '0.95 1.05'],
    [0.78, '1.02 0.99'],
    [0.9, '0.995 1.005'],
    [1, '1 1'],
  ];
  play(p.island, tug.map(([offset, scale]) => ({ offset, scale })), { duration: 800, easing: 'ease-in-out' });
  // The lens swells in around the mascot, rides with it, and pops.
  play(
    p.lens,
    [
      { offset: 0, opacity: 0, scale: '0.8' },
      { offset: 0.14, opacity: 1, scale: '1' },
      { offset: 0.58, opacity: 1, scale: '1' },
      { offset: 0.8, opacity: 0.8, scale: '1.06' },
      { offset: 1, opacity: 0, scale: '1.12' },
    ],
    { duration: 800, easing: 'ease-in-out', fill: 'both' },
  );
  play(
    p.fx,
    [
      { offset: 0, transform: 'scale(1, 1)' },
      { offset: 0.22, transform: 'scale(0.9, 1.1)' },
      { offset: 0.5, transform: 'scale(1.08, 0.94)' },
      { offset: 0.74, transform: 'scale(0.98, 1.03)' },
      { offset: 1, transform: 'scale(1, 1)' },
    ],
    { duration: 800, easing: 'ease-in-out' },
  );
}

const ENTER: Record<EnterStyle, (p: Parts, play: Play, at: At, set: Set) => void> = {
  /** The pill reaches out, grabs the mascot with a stretch of liquid, and pulls it in. */
  suck(p, play, at, set) {
    squash(
      p,
      play,
      [
        [0, 1, 1],
        [0.2, 1.24, 0.9],
        [0.46, 1.28, 0.88],
        [0.62, 0.9, 1.1],
        [0.76, 1.05, 0.97],
        [0.88, 0.99, 1.01],
        [1, 1, 1],
      ],
      1100,
    );
    at(150, () => set({ slot: 'pill' }));
    play(p.root.querySelector('.goo-slot'), [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { duration: 760, fill: 'both' });
    play(
      p.fx,
      [
        { offset: 0, transform: 'scale(1, 1)' },
        { offset: 0.3, transform: 'scale(0.86, 1.16)' },
        { offset: 0.62, transform: 'scale(1.1, 0.9)' },
        { offset: 1, transform: 'scale(1, 1)' },
      ],
      { duration: 700, delay: 100, easing: 'ease-in-out' },
    );
    at(1100, () => set({ fx: null }));
  },

  /** The mascot winds up, cuts across the pill, the cut opens, and it dives through. */
  slash(p, play, at, set) {
    play(
      p.fx,
      [
        { offset: 0, transform: 'translate(0px, 0px) rotate(0deg)' },
        { offset: 0.42, transform: 'translate(-16px, -4px) rotate(-28deg)', easing: 'cubic-bezier(0.5, 0, 1, 0.6)' },
        { offset: 0.7, transform: 'translate(44px, 8px) rotate(38deg)' },
        { offset: 1, transform: 'translate(0px, 0px) rotate(0deg)' },
      ],
      { duration: 360, easing: 'ease-out' },
    );
    const streak = p.root.querySelector('.fx-slash path');
    play(
      streak,
      [
        { strokeDashoffset: 1, opacity: 1 },
        { strokeDashoffset: 0, opacity: 1, offset: 0.4 },
        { strokeDashoffset: 0, opacity: 0 },
      ],
      { duration: 340, delay: 165, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)', fill: 'backwards' },
    );
    const slit = p.root.querySelector('.fx-slit');
    play(
      slit,
      [
        { transform: 'rotate(-35deg) scale(0, 0)', opacity: 1 },
        { transform: 'rotate(-35deg) scale(1.1, 1)', opacity: 1, offset: 0.35 },
        { transform: 'rotate(-35deg) scale(1, 1)', opacity: 1, offset: 0.78 },
        { transform: 'rotate(-35deg) scale(0, 0)', opacity: 1 },
      ],
      { duration: 800, delay: 230, easing: 'cubic-bezier(0.3, 1.3, 0.5, 1)', fill: 'backwards' },
    );
    at(280, () => set({ slot: 'pill' }));
    squash(
      p,
      play,
      [
        [0, 1, 1],
        [0.3, 0.93, 1.07],
        [0.62, 1.04, 0.97],
        [1, 1, 1],
      ],
      520,
      880,
    );
    at(1400, () => set({ fx: null }));
  },

  /** The mascot winds up and punches the pill. It cracks, bursts open, and the mascot goes in. */
  punch(p, play, at, set) {
    const root = p.root;
    play(
      p.fx,
      [
        { offset: 0, transform: 'translate(0px, 0px) scale(1, 1) rotate(0deg)' },
        { offset: 0.5, transform: 'translate(-22px, 2px) scale(0.86, 1.1) rotate(-8deg)' },
        { offset: 0.74, transform: 'translate(6px, 0px) scale(1.2, 0.84) rotate(0deg)' },
        { offset: 1, transform: 'translate(0px, 0px) scale(1, 1) rotate(0deg)' },
      ],
      { duration: 340, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
    );
    at(170, () => set({ slot: 'strike' }));

    // Impact.
    at(250, () => {
      squash(
        p,
        play,
        [
          [0, 1, 1],
          [0.22, 0.84, 1.08],
          [0.5, 1.05, 0.97],
          [0.78, 0.99, 1.01],
          [1, 1, 1],
        ],
        620,
      );
      play(root, [{ translate: '0px 0px' }, { translate: '3px -2px' }, { translate: '-3px 1px' }, { translate: '2px 0px' }, { translate: '0px 0px' }], {
        duration: 240,
      });
      play(root.querySelector('.fx-flash'), [{ transform: 'scale(0.2)', opacity: 0.95 }, { transform: 'scale(2.4)', opacity: 0 }], {
        duration: 260,
        easing: 'ease-out',
        fill: 'backwards',
      });
      root.querySelectorAll('.fx-cracks path').forEach((path, i) => {
        play(
          path,
          [
            { strokeDashoffset: 1, opacity: 1 },
            { strokeDashoffset: 0, opacity: 1, offset: 0.16 },
            { strokeDashoffset: 0, opacity: 1, offset: 0.7 },
            { strokeDashoffset: 0, opacity: 0 },
          ],
          { duration: 700, delay: i * 18, easing: 'ease-out', fill: 'backwards' },
        );
      });
      root.querySelectorAll('.fx-shards i').forEach((shard, i) => {
        const [dx, dy, spin] = SHARDS[i % SHARDS.length]!;
        play(
          shard,
          [
            { transform: 'translate(0px, 0px) rotate(0deg)', opacity: 1 },
            { transform: `translate(${dx}px, ${dy}px) rotate(${spin}deg)`, opacity: 1, offset: 0.7 },
            { transform: `translate(${dx * 1.15}px, ${dy * 1.15 + 14}px) rotate(${spin * 1.2}deg)`, opacity: 0 },
          ],
          { duration: 560, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)', fill: 'backwards' },
        );
      });
    });

    at(330, () => set({ slot: 'pill' }));
    at(1000, () => set({ fx: null }));
  },
};

/** Fixed offsets so shards fly the same way every time and tests can rely on them. */
const SHARDS: Array<[number, number, number]> = [
  [-58, -22, 220],
  [-44, 30, -180],
  [-74, 4, 300],
  [-30, -34, 140],
  [-36, 44, -260],
  [-64, 22, 200],
  [-22, -12, -120],
];
