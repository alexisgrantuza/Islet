import type { IslandNotification } from '@islet/core';

/** Short chimes made in code, so there are no audio files to ship. Each kind of message has its own. */
export type Chime = 'done' | 'level' | 'ask' | 'alert' | 'info' | 'open' | 'gulp' | 'tick';

/** A completion that also levelled you up or hit a streak milestone stays up longer (7s), which is how it is told apart here. */
export function chimeFor(n: Pick<IslandNotification, 'kind' | 'priority' | 'ttlMs'>): Chime {
  if (n.kind === 'focus-ended') return 'done';
  if (n.kind === 'task-completed') return n.ttlMs >= 7000 ? 'level' : 'done';
  if (n.kind === 'completion-proposal') return 'ask';
  if (n.kind === 'deadline' || n.kind === 'overdue' || n.kind === 'streak-risk' || n.priority >= 3) return 'alert';
  if (n.kind === 'degraded') return 'alert';
  return 'info';
}

let context: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!context) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      context = new Ctor();
    } catch {
      return null;
    }
  }
  return context;
}

/** Browsers only allow sound after a click or key press, so the first one wakes the audio engine. */
export function unlockAudio(): void {
  const ctx = audio();
  if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => {});
}

interface Note {
  /** Seconds after the start. */
  at: number;
  hz: number;
  /** Seconds the note rings. */
  ring: number;
  gain: number;
  type?: OscillatorType;
  /** Glide to this pitch over the note. */
  to?: number;
  /** One clean tone, no overtones. */
  plain?: boolean;
}

const SCORES: Record<Chime, Note[]> = {
  // A bright two-note rise: finished.
  done: [
    { at: 0, hz: 659.25, ring: 0.55, gain: 0.8 },
    { at: 0.09, hz: 987.77, ring: 0.9, gain: 0.9 },
  ],
  // A little major arpeggio: levelled up.
  level: [
    { at: 0, hz: 523.25, ring: 0.5, gain: 0.7 },
    { at: 0.08, hz: 659.25, ring: 0.5, gain: 0.75 },
    { at: 0.16, hz: 783.99, ring: 0.6, gain: 0.8 },
    { at: 0.26, hz: 1046.5, ring: 1.3, gain: 0.9 },
    { at: 0.26, hz: 1318.5, ring: 1.0, gain: 0.35 },
  ],
  // A soft question: two notes, the second a little higher.
  ask: [
    { at: 0, hz: 783.99, ring: 0.4, gain: 0.7 },
    { at: 0.13, hz: 987.77, ring: 0.6, gain: 0.8 },
  ],
  // Two low, rounded taps. Noticeable without being a scold.
  alert: [
    { at: 0, hz: 329.63, ring: 0.38, gain: 0.9, type: 'triangle' },
    { at: 0.16, hz: 261.63, ring: 0.5, gain: 0.9, type: 'triangle' },
  ],
  // One quiet pluck.
  info: [{ at: 0, hz: 880, ring: 0.45, gain: 0.55 }],
  // A file is being held over the island: a small upward blip, like a mouth opening.
  open: [{ at: 0, hz: 392, to: 659.25, ring: 0.16, gain: 0.5, plain: true }],
  // The file is swallowed: two quick falling blips.
  gulp: [
    { at: 0, hz: 440, to: 196, ring: 0.17, gain: 0.9, plain: true },
    { at: 0.11, hz: 330, to: 165, ring: 0.15, gain: 0.7, plain: true },
  ],
  // One step of the progress bar.
  tick: [{ at: 0, hz: 2400, ring: 0.04, gain: 0.3, plain: true }],
};

/** A struck-bell voice: a sine with a few quieter overtones that die away faster than the fundamental. */
function ring(ctx: AudioContext, out: AudioNode, start: number, note: Note): void {
  const partials: Array<[number, number, number]> =
    note.type === 'triangle' || note.plain
      ? [[1, 1, 1]]
      : [
          [1, 1, 1],
          [2.01, 0.28, 0.55],
          [3.02, 0.1, 0.3],
        ];
  for (const [ratio, level, life] of partials) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = note.type ?? 'sine';
    const end = start + note.ring * life;
    osc.frequency.setValueAtTime(note.hz * ratio, start);
    if (note.to) osc.frequency.exponentialRampToValueAtTime(note.to * ratio, Math.max(start + 0.02, end - 0.01));
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(note.gain * level, start + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(env).connect(out);
    osc.start(start);
    osc.stop(end + 0.05);
  }
}

/** Plays one chime. `volume` is 0 to 1; a silent or unavailable audio engine is not an error. */
export function playChime(chime: Chime, volume: number): void {
  const ctx = audio();
  if (!ctx || volume <= 0) return;
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  const master = ctx.createGain();
  master.gain.value = Math.min(1, Math.max(0, volume)) * 0.22;
  const limiter = ctx.createDynamicsCompressor();
  master.connect(limiter).connect(ctx.destination);
  const t0 = ctx.currentTime + 0.02;
  for (const note of SCORES[chime]) ring(ctx, master, t0 + note.at, note);
}
