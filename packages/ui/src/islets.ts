// Little islets that play around the island while a note is being read.
//
// Where an islet is, what it says and when it jumps are plain functions of time and a few numbers, so they can be tested
// without a browser. `useIslets` measures the island, calls `step` once a frame and writes the poses to the page.

export const ISLET_COUNT = 3;

/** The island in the mode it is in, and how far the islets may stray from the centre line. */
export interface Arena {
  width: number;
  height: number;
  /** Extra room wanted on the left, for the mascot that waits beside a message. */
  leftReach: number;
  /** Half the width of the window, less a margin. */
  maxHalf: number;
}

export interface Ring {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/** How far outside the island's sides the ring runs. */
const RING_MARGIN = 40;
/** The ring is seen from slightly above: the near pass dips below the bottom edge and the far pass hides behind the island. */
const RING_DEPTH = 15;
/** The ring's centre sits this far below the island's bottom edge, so the islets hang under it and their bubbles clear its contents. */
const RING_DROP = 2;

/** Beside a message the mascot waits at the left, so the islets keep to the right for their conversations. */
function sideLock(arena: Arena): 1 | undefined {
  return arena.leftReach > 0 ? 1 : undefined;
}

export function ringFor(arena: Arena): Ring {
  const cx = -arena.leftReach / 2;
  const wanted = arena.width / 2 + RING_MARGIN + arena.leftReach / 2;
  const rx = Math.max(60, Math.min(wanted, arena.maxHalf - Math.abs(cx)));
  return { cx, cy: arena.height + RING_DROP, rx, ry: RING_DEPTH };
}

/** A point on the ring. `theta` 0 is the right end, a quarter turn on is the near side, then the left end, then the far side. */
export function ringPoint(ring: Ring, theta: number): { x: number; y: number } {
  return { x: ring.cx + ring.rx * Math.cos(theta), y: ring.cy + ring.ry * Math.sin(theta) };
}

/** Whether a point on the ring is on the near side, so in front of the island instead of behind it. */
export function isFront(theta: number): boolean {
  return Math.sin(theta) > 0;
}

const TAU = Math.PI * 2;
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
/** The shortest signed turn from `from` to `to`. */
const turn = (to: number, from: number) => ((((to - from) % TAU) + TAU + Math.PI) % TAU) - Math.PI;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---- what they say --------------------------------------------------------

export type Glyph = 'ask' | 'wow' | 'ok' | 'note';
/** What a speech bubble shows: someone typing, a line of text, or a small reaction. */
export type Say = { kind: 'dots' } | { kind: 'bars'; widths: readonly [number, number] } | { kind: 'glyph'; glyph: Glyph };

const dots: Say = { kind: 'dots' };
const bars = (a: number, b: number): Say => ({ kind: 'bars', widths: [a, b] });
const glyph = (g: Glyph): Say => ({ kind: 'glyph', glyph: g });

interface Line {
  /** Which of the two talking: 0 is the first of the pair. */
  who: 0 | 1;
  at: number;
  dur: number;
  say: Say;
  /** Jumps as the line starts. */
  hop?: boolean;
}

/** Three little conversations, in seconds from the moment the pair has met. */
const DIALOGUES: readonly (readonly Line[])[] = [
  [
    { who: 0, at: 0.2, dur: 0.5, say: dots },
    { who: 0, at: 0.7, dur: 1.0, say: bars(72, 44) },
    { who: 1, at: 1.7, dur: 0.5, say: dots },
    { who: 1, at: 2.2, dur: 0.9, say: glyph('wow'), hop: true },
    { who: 0, at: 3.2, dur: 0.9, say: glyph('ok') },
  ],
  [
    { who: 1, at: 0.2, dur: 0.4, say: dots },
    { who: 1, at: 0.6, dur: 0.9, say: glyph('ask') },
    { who: 0, at: 1.5, dur: 0.45, say: dots },
    { who: 0, at: 1.95, dur: 1.15, say: bars(54, 78) },
    { who: 1, at: 3.1, dur: 0.5, say: dots },
    { who: 1, at: 3.6, dur: 0.6, say: glyph('note'), hop: true },
  ],
  [
    { who: 0, at: 0.2, dur: 0.4, say: dots },
    { who: 0, at: 0.6, dur: 0.8, say: glyph('note') },
    { who: 1, at: 1.4, dur: 0.45, say: dots },
    { who: 1, at: 1.85, dur: 1.1, say: bars(84, 36) },
    { who: 0, at: 2.95, dur: 0.4, say: dots },
    { who: 0, at: 3.35, dur: 0.85, say: glyph('wow'), hop: true },
  ],
];

/** One round of play: a pair walks over and talks, then everyone goes round again and somebody hops. */
export const CYCLE = 8;
/** Seconds into a round when the pair starts to walk to their spots. */
const GATHER_FROM = 1.0;
/** ...when they have met and the first line begins. */
const TALK_FROM = 1.7;
/** ...when they part and go back to circling. */
const GATHER_TO = 6.0;

export interface Chat {
  /** Which round this is. */
  n: number;
  pair: readonly [number, number];
  /** The end of the ring they meet at: -1 is the left. */
  side: -1 | 1;
  variant: number;
  /** Which of the pair stands further out. */
  outer: 0 | 1;
  bystander: number;
}

const PAIRS = [
  [0, 1],
  [1, 2],
  [2, 0],
] as const;

/** `lock` keeps every conversation at one end, for when the other end is taken (the mascot waits there beside a message). */
export function chatFor(n: number, lock?: -1 | 1): Chat {
  const pair = PAIRS[n % 3]!;
  return {
    n,
    pair,
    side: lock ?? (n % 2 === 0 ? -1 : 1),
    variant: (n + Math.floor(n / 3)) % DIALOGUES.length,
    outer: (Math.floor(n / 2) % 2) as 0 | 1,
    bystander: 3 - pair[0] - pair[1],
  };
}

export interface ChatMoment {
  chat: Chat;
  /** Seconds since they began to talk; negative while they are still walking over. */
  tau: number;
}

/** Who is meeting whom at this point in the play, if anyone. */
export function chatAt(playT: number, lock?: -1 | 1): ChatMoment | null {
  const n = Math.floor((playT - GATHER_FROM) / CYCLE);
  if (n < 0) return null;
  const local = playT - n * CYCLE;
  if (local > GATHER_TO) return null;
  return { chat: chatFor(n, lock), tau: local - TALK_FROM };
}

/** What this islet's bubble shows right now. */
export function bubbleFor(playT: number, islet: number, lock?: -1 | 1): Say | null {
  const moment = chatAt(playT, lock);
  if (!moment) return null;
  const who = moment.chat.pair.indexOf(islet);
  if (who < 0) return null;
  const line = DIALOGUES[moment.chat.variant]!.find((l) => l.who === who && moment.tau >= l.at && moment.tau < l.at + l.dur);
  return line?.say ?? null;
}

/** How long the longest conversation runs after the pair has met. */
export const TALK_SECONDS = Math.max(...DIALOGUES.map((d) => Math.max(...d.map((l) => l.at + l.dur))));

// ---- jumping ----------------------------------------------------------------

export const HOP_SECONDS = 0.5;
const LAND_SECONDS = 0.18;
const HOP_HEIGHT = 17;
export const HOP_TOTAL = HOP_SECONDS + LAND_SECONDS;

/** Height and squash through a hop: stretched in the air, flattened on landing, then back to normal. */
export function hopPose(t: number): { dy: number; sx: number; sy: number } {
  if (t < 0 || t >= HOP_TOTAL) return { dy: 0, sx: 1, sy: 1 };
  let dy = 0;
  let sy: number;
  if (t < HOP_SECONDS) {
    const u = t / HOP_SECONDS;
    dy = -HOP_HEIGHT * 4 * u * (1 - u);
    sy = 1 + 0.16 * Math.abs(Math.cos(Math.PI * u));
  } else {
    const w = (t - HOP_SECONDS) / LAND_SECONDS;
    sy = 1 + 0.16 * (1 - w) * (1 - w) - 0.22 * Math.sin(Math.PI * w);
  }
  return { dy, sx: 1 - (sy - 1) * 0.7, sy };
}

/** When each of this islet's hops in a round begins, in seconds from the start of the play. */
function hopStarts(n: number, islet: number): number[] {
  const base = n * CYCLE;
  const chat = chatFor(n);
  const starts: number[] = [];
  for (const line of DIALOGUES[chat.variant]!) if (line.hop && chat.pair[line.who] === islet) starts.push(base + TALK_FROM + line.at);
  if (n % 3 === islet) starts.push(base + 6.4);
  if ((n + 1) % 3 === islet) starts.push(base + 7.3);
  return starts;
}

/** Seconds since this islet's current hop began, or -1 when it is on the ground. */
export function hopAge(playT: number, islet: number): number {
  const n = Math.floor((playT - GATHER_FROM) / CYCLE);
  for (const round of [n - 1, n]) {
    if (round < 0) continue;
    for (const start of hopStarts(round, islet)) {
      const age = playT - start;
      if (age >= 0 && age < HOP_TOTAL) return age;
    }
  }
  return -1;
}

// ---- where they stand ---------------------------------------------------------

/** Round the ring at their own pace, in radians per second, so they drift apart and back together. */
const SPEED = [0.62, 0.55, 0.69] as const;
/** Where each begins; all of them are let out of the island's near edge and spread from there. */
const START_THETA = [2.5, 0.7, 4.6] as const;
/** How far round from the end of the ring the outer one of a talking pair stands. */
const SPOT = 0.26;
/** Pixels between the two who are talking. */
const GAP = 54;
/** How briskly an islet turns to its spot. */
const GATHER_RATE = 4.2;

/** The angle each of a pair, and the one watching from the other end, walks to. */
export function spotFor(ring: Ring, chat: Chat, islet: number): number {
  const outerAngle = chat.side < 0 ? Math.PI - SPOT : SPOT;
  if (islet === chat.bystander) return chat.side < 0 ? SPOT + 0.15 : Math.PI - SPOT - 0.15;
  const isOuter = islet === chat.pair[chat.outer];
  if (isOuter) return outerAngle;
  const outerX = Math.cos(outerAngle);
  return Math.acos(clamp(outerX - (chat.side * GAP) / ring.rx, -1, 1));
}

// ---- the simulation -------------------------------------------------------------

export type Phase = 'in' | 'play' | 'cheer' | 'out' | 'off';

export interface IsletState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  theta: number;
  /** 0 is gone, 1 is full size; it overshoots a little on the way in, which is the pop. */
  appear: number;
  appearV: number;
}

export interface Sim {
  phase: Phase;
  /** Seconds since the islets were let out. */
  age: number;
  /** Seconds the script has run for. */
  playT: number;
  /** Seconds in the current phase. */
  phaseT: number;
  islets: IsletState[];
}

const IN_SECONDS = 0.9;
/** The time each islet takes to follow the one before it out of the island. */
const IN_STAGGER = 0.12;
const CHEER_SECONDS = 0.62;
const CHEER_STAGGER = 0.07;
const OUT_SECONDS = 0.5;

const FOLLOW_K = 160;
const FOLLOW_C = 18;
const POP_K = 190;
const POP_C = 15;
/** Critically damped: going away should not overshoot below nothing. */
const GONE_C = 2 * Math.sqrt(POP_K);

export function createSim(arena: Arena): Sim {
  return {
    phase: 'in',
    age: 0,
    playT: 0,
    phaseT: 0,
    islets: START_THETA.map((theta) => ({ x: 0, y: arena.height + 2, vx: 0, vy: 0, theta, appear: 0, appearV: 0 })),
  };
}

/** The reading is over: cheer once together and go home, or go home straight away. */
export function finish(sim: Sim, how: 'cheer' | 'out'): void {
  if (sim.phase === 'off' || sim.phase === 'out') return;
  if (sim.phase === 'cheer' && how === 'cheer') return;
  sim.phase = how;
  sim.phaseT = 0;
}

/** Another reading began while they were still leaving: they come back out and carry on where the script left off. */
export function resume(sim: Sim): void {
  if (sim.phase !== 'cheer' && sim.phase !== 'out') return;
  sim.phase = 'play';
  sim.phaseT = 0;
}

export function step(sim: Sim, dt: number, arena: Arena): void {
  if (sim.phase === 'off' || dt <= 0) return;
  const ring = ringFor(arena);
  sim.age += dt;
  sim.phaseT += dt;
  const playing = sim.phase === 'in' || sim.phase === 'play';
  if (playing) sim.playT += dt;
  if (sim.phase === 'in' && sim.phaseT >= IN_SECONDS) {
    sim.phase = 'play';
    sim.phaseT = 0;
  } else if (sim.phase === 'cheer' && sim.phaseT >= CHEER_SECONDS) {
    sim.phase = 'out';
    sim.phaseT = 0;
  } else if (sim.phase === 'out' && sim.phaseT >= OUT_SECONDS) {
    sim.phase = 'off';
    for (const s of sim.islets) s.appear = s.appearV = s.vx = s.vy = 0;
    return;
  }

  const moment = playing ? chatAt(sim.playT, sideLock(arena)) : null;
  const wanted = sim.phase === 'out' ? 0 : 1;
  // Fixed sub-steps keep the springs stable when a frame is long.
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / steps;

  sim.islets.forEach((s, i) => {
    if (sim.phase !== 'out') {
      if (moment) {
        s.theta = wrap(s.theta + turn(spotFor(ring, moment.chat, i), s.theta) * (1 - Math.exp(-GATHER_RATE * dt)));
      } else {
        s.theta = wrap(s.theta + SPEED[i]! * dt);
      }
    }
    const goal = sim.phase === 'out' ? { x: 0, y: Math.max(arena.height - 8, 0) } : ringPoint(ring, s.theta);
    const arrives = sim.age >= i * IN_STAGGER ? wanted : 0;
    for (let k = 0; k < steps; k++) {
      s.vx += (FOLLOW_K * (goal.x - s.x) - FOLLOW_C * s.vx) * h;
      s.vy += (FOLLOW_K * (goal.y - s.y) - FOLLOW_C * s.vy) * h;
      s.x += s.vx * h;
      s.y += s.vy * h;
      s.appearV += (POP_K * (arrives - s.appear) - (arrives === 0 ? GONE_C : POP_C) * s.appearV) * h;
      s.appear += s.appearV * h;
    }
    if (arrives === 0 && s.appear < 0) s.appear = s.appearV = 0;
  });
}

export interface Pose {
  /** Pixels from the island's top centre. */
  x: number;
  y: number;
  sx: number;
  sy: number;
  rot: number;
  front: boolean;
  /** -1 looks left, 1 looks right. */
  look: number;
  happy: boolean;
  say: Say | null;
  /** Which way the bubble leans, toward whoever it is talking to. */
  lean: -1 | 0 | 1;
  shown: boolean;
}

export function poseOf(sim: Sim, i: number, arena: Arena): Pose {
  const ring = ringFor(arena);
  const s = sim.islets[i]!;
  const playing = sim.phase === 'in' || sim.phase === 'play';
  const moment = playing ? chatAt(sim.playT, sideLock(arena)) : null;

  const age = sim.phase === 'cheer' ? sim.phaseT - CHEER_STAGGER * i : playing ? hopAge(sim.playT, i) : -1;
  const hop = hopPose(age);

  // Fast sideways travel stretches, a fast climb or drop stretches the other way.
  const along = Math.min(0.2, Math.abs(s.vx) / 1100);
  const up = Math.min(0.14, Math.abs(s.vy) / 1400);
  const depth = Math.sin(s.theta);
  const size = Math.max(0, s.appear) * (1 + 0.14 * depth);

  let look = clamp(s.vx / 160, -1, 1);
  let lean: -1 | 0 | 1 = 0;
  if (moment) {
    const { chat } = moment;
    if (i === chat.bystander) {
      look = chat.side;
    } else {
      const isOuter = i === chat.pair[chat.outer];
      look = isOuter ? -chat.side : chat.side;
      lean = look as -1 | 1;
    }
  }

  return {
    x: s.x,
    y: s.y + hop.dy + (moment && moment.tau >= 0 && moment.tau <= TALK_SECONDS ? Math.sin(sim.age * 4.2 + i * 2) * 0.8 : 0),
    sx: (1 + along - up * 0.6) * hop.sx * size,
    sy: (1 - along * 0.7 + up) * hop.sy * size,
    rot: clamp(s.vx / 40, -10, 10),
    front: isFront(s.theta),
    look,
    happy: sim.phase === 'cheer' || sim.phase === 'out',
    say: playing ? bubbleFor(sim.playT, i, sideLock(arena)) : null,
    lean,
    shown: s.appear > 0.015,
  };
}
