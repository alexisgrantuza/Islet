import { describe, expect, it } from 'vitest';
import type { Arena, Sim } from '../src/islets';
import {
  CYCLE,
  HOP_SECONDS,
  HOP_TOTAL,
  ISLET_COUNT,
  TALK_SECONDS,
  bubbleFor,
  chatAt,
  chatFor,
  createSim,
  finish,
  hopAge,
  hopPose,
  isFront,
  poseOf,
  ringFor,
  ringPoint,
  step,
} from '../src/islets';

const CARD: Arena = { width: 360, height: 130, leftReach: 0, maxHalf: 298 };
const PILL: Arena = { width: 188, height: 40, leftReach: 0, maxHalf: 298 };
const NOTICE: Arena = { width: 352, height: 56, leftReach: 84, maxHalf: 298 };

function run(sim: Sim, seconds: number, arena: Arena, fps = 60): void {
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) step(sim, 1 / fps, arena);
}

describe('the ring they go round on', () => {
  it('runs outside the island and tilts, so the near side dips below the bottom edge and the far side hides behind it', () => {
    const ring = ringFor(CARD);
    expect(ring.rx).toBeGreaterThan(CARD.width / 2);
    expect(ringPoint(ring, Math.PI / 2).y).toBeGreaterThan(ring.cy);
    expect(ringPoint(ring, (3 * Math.PI) / 2).y).toBeLessThan(ring.cy);
    expect(isFront(Math.PI / 2)).toBe(true);
    expect(isFront((3 * Math.PI) / 2)).toBe(false);
    // The near side hangs clear below the island; the far side is hidden by it.
    expect(ringPoint(ring, Math.PI / 2).y).toBeGreaterThan(CARD.height + 10);
    expect(ringPoint(ring, (3 * Math.PI) / 2).y).toBeLessThan(CARD.height - 5);
  });

  it('follows the island as it grows, and never leaves the window', () => {
    expect(ringFor(CARD).rx).toBeGreaterThan(ringFor(PILL).rx);
    for (const arena of [PILL, CARD, NOTICE, { ...CARD, maxHalf: 200 }]) {
      const ring = ringFor(arena);
      expect(Math.abs(ring.cx) + ring.rx).toBeLessThanOrEqual(Math.max(arena.maxHalf, 60));
    }
  });

  it('leaves room for the mascot that waits beside a message', () => {
    const ring = ringFor(NOTICE);
    const mascotX = -NOTICE.width / 2 - 48;
    expect(ring.cx - ring.rx).toBeLessThan(mascotX - 32);
  });
});

describe('the conversations', () => {
  it('give each pair a turn and swap the ends they meet at', () => {
    const rounds = Array.from({ length: 6 }, (_, n) => chatFor(n));
    for (const chat of rounds) {
      expect(new Set([...chat.pair, chat.bystander]).size).toBe(ISLET_COUNT);
    }
    const seen = new Set(rounds.map((c) => `${c.pair.join('-')}@${c.side}`));
    expect(seen.size).toBe(6);
    expect(rounds.map((c) => c.side)).toEqual([-1, 1, -1, 1, -1, 1]);
  });

  it('only start once the islets are out, and are over before the next round begins', () => {
    expect(chatAt(0.5)).toBeNull();
    const walking = chatAt(1.2)!;
    expect(walking.tau).toBeLessThan(0);
    expect(chatAt(1.7)!.tau).toBeCloseTo(0, 5);
    expect(chatAt(1.7 + TALK_SECONDS)).not.toBeNull();
    expect(chatAt(6.5)).toBeNull();
    expect(chatAt(CYCLE + 1.5)!.chat.n).toBe(1);
  });

  it('are spoken by the pair alone, one at a time, with at most a blink of overlap', () => {
    let overlap = 0;
    for (let t = 0; t < CYCLE * 9; t += 0.02) {
      const moment = chatAt(t);
      const speaking = Array.from({ length: ISLET_COUNT }, (_, i) => bubbleFor(t, i));
      const count = speaking.filter(Boolean).length;
      expect(count).toBeLessThanOrEqual(2);
      if (count === 2) overlap += 0.02;
      if (moment) expect(speaking[moment.chat.bystander]).toBeNull();
      else expect(count).toBe(0);
    }
    // Nine rounds of conversation, and the speakers hand over cleanly.
    expect(overlap).toBeLessThan(0.15 * 9);
  });

  it('start with someone typing and show something different to say each time', () => {
    for (let n = 0; n < 3; n++) {
      const chat = chatFor(n);
      const first = chat.pair[0];
      const second = chat.pair[1];
      const kinds = new Set<string>();
      let sawTyping = false;
      for (let t = 1.7; t < 1.7 + TALK_SECONDS; t += 0.05) {
        for (const i of [first, second]) {
          const say = bubbleFor(n * CYCLE + t, i);
          if (say) kinds.add(say.kind);
          if (say?.kind === 'dots') sawTyping = true;
        }
      }
      expect(sawTyping).toBe(true);
      expect(kinds.size).toBeGreaterThanOrEqual(2);
    }
    // Different rounds do not say the same thing.
    const scripts = [0, 1, 2].map((n) => {
      const chat = chatFor(n);
      const out: string[] = [];
      for (let t = 1.7; t < 1.7 + TALK_SECONDS; t += 0.1) {
        out.push(JSON.stringify([bubbleFor(n * CYCLE + t, chat.pair[0]), bubbleFor(n * CYCLE + t, chat.pair[1])]));
      }
      return out.join('|');
    });
    expect(new Set(scripts).size).toBe(3);
  });
});

describe('hopping', () => {
  it('rises, stretches in the air, and squashes on landing', () => {
    expect(hopPose(-0.1)).toEqual({ dy: 0, sx: 1, sy: 1 });
    expect(hopPose(HOP_TOTAL + 0.01)).toEqual({ dy: 0, sx: 1, sy: 1 });
    const apex = hopPose(HOP_SECONDS / 2);
    expect(apex.dy).toBeLessThan(-10);
    const air = hopPose(0.05);
    expect(air.sy).toBeGreaterThan(1);
    expect(air.sx).toBeLessThan(1);
    const landing = hopPose(HOP_SECONDS + 0.09);
    expect(landing.sy).toBeLessThan(1);
    expect(landing.sx).toBeGreaterThan(1);
    expect(landing.dy).toBe(0);
  });

  it('is smooth where the jump becomes the landing', () => {
    const before = hopPose(HOP_SECONDS - 1e-6);
    const after = hopPose(HOP_SECONDS + 1e-6);
    expect(after.sy).toBeCloseTo(before.sy, 3);
    expect(after.sx).toBeCloseTo(before.sx, 3);
    expect(Math.abs(hopPose(HOP_TOTAL - 1e-6).sy - 1)).toBeLessThan(0.01);
  });

  it('gives everyone a turn to jump, and the one who just said something wow jumps with it', () => {
    // Round 0: the second of the pair (islet 1) reacts at 1.7 + 2.2 s.
    expect(hopAge(3.9 + 0.1, 1)).toBeCloseTo(0.1, 5);
    expect(hopAge(3.9 + 0.1, 0)).toBe(-1);
    // Then it is the turn of islet 0 and islet 1 between the conversations.
    expect(hopAge(6.4 + 0.2, 0)).toBeCloseTo(0.2, 5);
    expect(hopAge(7.3 + 0.2, 1)).toBeCloseTo(0.2, 5);
    for (let islet = 0; islet < ISLET_COUNT; islet++) {
      let hops = 0;
      let was = -1;
      for (let t = 0; t < CYCLE * 3; t += 0.02) {
        const age = hopAge(t, islet);
        if (age >= 0 && was < 0) hops++;
        was = age;
      }
      expect(hops).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('the little simulation', () => {
  it('lets them out one after another and settles them on the ring', () => {
    const sim = createSim(CARD);
    run(sim, 0.05, CARD);
    expect(sim.islets[0]!.appear).toBeGreaterThan(0);
    expect(sim.islets[2]!.appear).toBe(0);
    expect(sim.phase).toBe('in');
    run(sim, 1.6, CARD);
    expect(sim.phase).toBe('play');
    for (const s of sim.islets) expect(s.appear).toBeGreaterThan(0.95);
    for (let i = 0; i < ISLET_COUNT; i++) expect(poseOf(sim, i, CARD).shown).toBe(true);
  });

  it('pops a little past full size on the way out of the island', () => {
    const sim = createSim(CARD);
    let peak = 0;
    for (let i = 0; i < 180; i++) {
      step(sim, 1 / 60, CARD);
      peak = Math.max(peak, sim.islets[0]!.appear);
    }
    expect(peak).toBeGreaterThan(1.02);
    expect(peak).toBeLessThan(1.3);
  });

  it('stays finite and inside the window for as long as the model thinks', () => {
    for (const arena of [PILL, CARD, NOTICE]) {
      const sim = createSim(arena);
      for (let frame = 0; frame < 60 * 120; frame++) {
        step(sim, 1 / 60, arena);
        for (let i = 0; i < ISLET_COUNT; i++) {
          const pose = poseOf(sim, i, arena);
          expect(Number.isFinite(pose.x) && Number.isFinite(pose.y) && Number.isFinite(pose.sx) && Number.isFinite(pose.sy)).toBe(true);
          expect(Math.abs(pose.x)).toBeLessThanOrEqual(arena.maxHalf + 16);
          expect(pose.y).toBeGreaterThan(-14);
          expect(pose.y).toBeLessThan(arena.height + 40);
          expect(pose.sx).toBeGreaterThanOrEqual(0);
          // Once they have settled they are never squashed away to nothing.
          if (sim.phase === 'play' && sim.age > 2) expect(pose.sx).toBeGreaterThan(0.6);
          expect(pose.sx).toBeLessThan(1.8);
          expect(pose.sy).toBeLessThan(1.8);
        }
      }
    }
  });

  it('copes with long frames', () => {
    const sim = createSim(CARD);
    for (let i = 0; i < 400; i++) step(sim, 0.2, CARD);
    for (const s of sim.islets) expect(Number.isFinite(s.x) && Number.isFinite(s.y)).toBe(true);
  });

  it('puts the pair close together at one end while they talk, and the third at the other', () => {
    const sim = createSim(CARD);
    run(sim, 3.2, CARD);
    expect(sim.playT).toBeCloseTo(3.2, 1);
    const chat = chatAt(sim.playT)!.chat;
    const [a, b] = chat.pair.map((i) => poseOf(sim, i, CARD));
    const watcher = poseOf(sim, chat.bystander, CARD);
    expect(chat.side).toBe(-1);
    expect(a!.x).toBeLessThan(-100);
    expect(b!.x).toBeLessThan(-100);
    expect(Math.abs(a!.x - b!.x)).toBeGreaterThan(40);
    expect(Math.abs(a!.x - b!.x)).toBeLessThan(80);
    expect(watcher.x).toBeGreaterThan(100);
    // They stand in front of the island, not behind it, so they can be seen.
    expect(a!.front && b!.front).toBe(true);
  });

  it('has each of the pair look at the other, and the watcher look at both', () => {
    const sim = createSim(CARD);
    run(sim, 3.0, CARD);
    const { chat } = chatAt(sim.playT)!;
    const outer = poseOf(sim, chat.pair[chat.outer], CARD);
    const inner = poseOf(sim, chat.pair[1 - chat.outer], CARD);
    const watcher = poseOf(sim, chat.bystander, CARD);
    // The left end: the one further out looks right toward the one further in, who looks back out.
    expect(outer.look).toBe(1);
    expect(inner.look).toBe(-1);
    expect(watcher.look).toBe(-1);
    expect(outer.lean).toBe(1);
    expect(watcher.lean).toBe(0);
  });

  it('keeps its conversations away from the mascot that waits beside a message', () => {
    const mascot = { left: -NOTICE.width / 2 - 48 - 32, right: -NOTICE.width / 2 - 48 + 32 };
    for (const round of [0, 1, 2, 3]) {
      const sim = createSim(NOTICE);
      run(sim, round * CYCLE + 3.4, NOTICE);
      const { chat } = chatAt(sim.playT, 1)!;
      expect(chat.side).toBe(1);
      for (const i of chat.pair) {
        const pose = poseOf(sim, i, NOTICE);
        expect(pose.x).toBeGreaterThan(60);
        expect(pose.say === null || pose.x > mascot.right + 80).toBe(true);
      }
      // The one who only watches waits beyond the mascot, not under it.
      const watcher = poseOf(sim, chat.bystander, NOTICE);
      expect(watcher.x).toBeLessThan(mascot.left - 4);
    }
  });

  it('goes back to circling when the talk is over', () => {
    const sim = createSim(CARD);
    run(sim, 5.5, CARD);
    const during = [0, 1, 2].map((i) => poseOf(sim, i, CARD).x);
    run(sim, 2.0, CARD);
    const after = [0, 1, 2].map((i) => poseOf(sim, i, CARD).x);
    expect(chatAt(sim.playT)).toBeNull();
    expect(after.some((x, i) => Math.abs(x - during[i]!) > 40)).toBe(true);
  });

  it('is the same every time', () => {
    const a = createSim(CARD);
    const b = createSim(CARD);
    run(a, 12, CARD);
    run(b, 12, CARD);
    for (let i = 0; i < ISLET_COUNT; i++) expect(poseOf(a, i, CARD)).toEqual(poseOf(b, i, CARD));
  });

  it('is in front of the island on the near side of the ring and behind it on the far side', () => {
    const sim = createSim(CARD);
    run(sim, 20, CARD);
    for (let i = 0; i < ISLET_COUNT; i++) expect(poseOf(sim, i, CARD).front).toBe(isFront(sim.islets[i]!.theta));
    const sides = new Set<boolean>();
    for (let frame = 0; frame < 60 * 30; frame++) {
      step(sim, 1 / 60, CARD);
      sides.add(poseOf(sim, 0, CARD).front);
    }
    expect(sides.size).toBe(2);
  });

  it('cheers together and then goes home when the reading went well', () => {
    const sim = createSim(CARD);
    run(sim, 3, CARD);
    finish(sim, 'cheer');
    expect(sim.phase).toBe('cheer');
    run(sim, 0.3, CARD);
    expect(poseOf(sim, 0, CARD).happy).toBe(true);
    expect(poseOf(sim, 0, CARD).say).toBeNull();
    // Everyone gets a hop, one after another.
    let jumped = 0;
    const cheer = createSim(CARD);
    run(cheer, 3, CARD);
    finish(cheer, 'cheer');
    const high = [0, 0, 0];
    for (let frame = 0; frame < 40; frame++) {
      step(cheer, 1 / 60, CARD);
      for (let i = 0; i < ISLET_COUNT; i++) high[i] = Math.max(high[i]!, hopPose(cheer.phaseT - 0.07 * i).dy * -1);
    }
    jumped = high.filter((h) => h > 8).length;
    expect(jumped).toBe(3);
    run(sim, 0.4, CARD);
    expect(sim.phase).toBe('out');
    run(sim, 0.6, CARD);
    expect(sim.phase).toBe('off');
    for (let i = 0; i < ISLET_COUNT; i++) expect(poseOf(sim, i, CARD).shown).toBe(false);
  });

  it('goes straight home when the reading failed', () => {
    const sim = createSim(CARD);
    run(sim, 3, CARD);
    finish(sim, 'out');
    expect(sim.phase).toBe('out');
    expect(poseOf(sim, 0, CARD).say).toBeNull();
    run(sim, 0.6, CARD);
    expect(sim.phase).toBe('off');
  });

  it('shrinks toward the island on the way home instead of overshooting below nothing', () => {
    const sim = createSim(CARD);
    run(sim, 3, CARD);
    finish(sim, 'out');
    for (let frame = 0; frame < 40; frame++) {
      step(sim, 1 / 60, CARD);
      for (const s of sim.islets) expect(s.appear).toBeGreaterThanOrEqual(0);
    }
  });

  it('ignores a second finish and does nothing once it is gone', () => {
    const sim = createSim(CARD);
    finish(sim, 'cheer');
    finish(sim, 'cheer');
    run(sim, 0.2, CARD);
    expect(sim.phase).toBe('cheer');
    finish(sim, 'out');
    expect(sim.phase).toBe('out');
    finish(sim, 'cheer');
    expect(sim.phase).toBe('out');
    run(sim, 1, CARD);
    expect(sim.phase).toBe('off');
    const before = JSON.stringify(sim);
    step(sim, 1 / 60, CARD);
    finish(sim, 'cheer');
    expect(JSON.stringify(sim)).toBe(before);
  });
});
