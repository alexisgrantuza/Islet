import { describe, expect, it } from 'vitest';
import {
  activeStreak,
  advanceStreak,
  emptyStreak,
  levelForXp,
  levelProgress,
  mascotStage,
  streakAtRisk,
  xpForCompletion,
  xpToReachLevel,
} from '../src/gamification';

describe('levels', () => {
  it('uses a quadratic curve with exact boundaries', () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(99)).toBe(1);
    expect(levelForXp(100)).toBe(2);
    expect(levelForXp(299)).toBe(2);
    expect(levelForXp(300)).toBe(3);
    expect(levelForXp(599)).toBe(3);
    expect(levelForXp(600)).toBe(4);
    expect(levelForXp(1000)).toBe(5);
  });

  it('is consistent with its own thresholds for many levels', () => {
    for (let level = 1; level <= 60; level++) {
      expect(levelForXp(xpToReachLevel(level))).toBe(level);
      if (level > 1) expect(levelForXp(xpToReachLevel(level) - 1)).toBe(level - 1);
    }
  });

  it('reports progress inside the current level', () => {
    expect(levelProgress(150)).toEqual({ level: 2, into: 50, span: 200, fraction: 0.25 });
    expect(levelProgress(0)).toEqual({ level: 1, into: 0, span: 100, fraction: 0 });
  });

  it('treats negative XP as zero', () => {
    expect(levelForXp(-50)).toBe(1);
  });
});

describe('mascot stages', () => {
  it('evolves at levels 3, 5 and 8', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 20].map(mascotStage)).toEqual([1, 1, 2, 2, 3, 3, 3, 4, 4]);
  });
});

describe('xpForCompletion', () => {
  it('scales by effort', () => {
    expect(xpForCompletion({ effort: 'S', priority: 'normal' }, 0).xp).toBe(10);
    expect(xpForCompletion({ effort: 'M', priority: 'normal' }, 0).xp).toBe(25);
    expect(xpForCompletion({ effort: 'L', priority: 'normal' }, 0).xp).toBe(50);
  });

  it('adds a high-priority bonus and a capped streak bonus', () => {
    expect(xpForCompletion({ effort: 'L', priority: 'high' }, 0).xp).toBe(63);
    expect(xpForCompletion({ effort: 'M', priority: 'normal' }, 3).xp).toBe(29);
    expect(xpForCompletion({ effort: 'S', priority: 'normal' }, 10).xp).toBe(15);
    expect(xpForCompletion({ effort: 'S', priority: 'normal' }, 400).xp).toBe(15);
  });

  it('exposes the breakdown so the UI can explain the award', () => {
    expect(xpForCompletion({ effort: 'M', priority: 'high' }, 2)).toEqual({
      xp: 34,
      base: 25,
      priorityMultiplier: 1.25,
      streakMultiplier: 1.1,
    });
  });
});

describe('streaks', () => {
  it('starts, extends and ignores repeat completions on the same day', () => {
    const first = advanceStreak(emptyStreak(), '2026-10-04');
    expect(first).toEqual({ current: 1, best: 1, lastDay: '2026-10-04' });
    const second = advanceStreak(first, '2026-10-05');
    expect(second).toEqual({ current: 2, best: 2, lastDay: '2026-10-05' });
    expect(advanceStreak(second, '2026-10-05')).toBe(second);
  });

  it('resets after a missed day but remembers the best run', () => {
    const run = advanceStreak(advanceStreak(emptyStreak(), '2026-10-04'), '2026-10-05');
    expect(advanceStreak(run, '2026-10-07')).toEqual({ current: 1, best: 2, lastDay: '2026-10-07' });
  });

  it('continues across month and year boundaries', () => {
    expect(advanceStreak({ current: 4, best: 4, lastDay: '2026-09-30' }, '2026-10-01').current).toBe(5);
    expect(advanceStreak({ current: 9, best: 9, lastDay: '2026-12-31' }, '2027-01-01').current).toBe(10);
  });

  it('reports the active streak with lapse handling', () => {
    const s = { current: 5, best: 5, lastDay: '2026-10-03' };
    expect(activeStreak(s, '2026-10-03')).toBe(5);
    expect(activeStreak(s, '2026-10-04')).toBe(5);
    expect(activeStreak(s, '2026-10-05')).toBe(0);
    expect(activeStreak(emptyStreak(), '2026-10-05')).toBe(0);
  });

  it('flags a streak at risk only when a 2+ day streak ended yesterday', () => {
    expect(streakAtRisk({ current: 3, best: 3, lastDay: '2026-10-03' }, '2026-10-04')).toBe(true);
    expect(streakAtRisk({ current: 1, best: 1, lastDay: '2026-10-03' }, '2026-10-04')).toBe(false);
    expect(streakAtRisk({ current: 3, best: 3, lastDay: '2026-10-04' }, '2026-10-04')).toBe(false);
    expect(streakAtRisk({ current: 3, best: 3, lastDay: '2026-10-02' }, '2026-10-04')).toBe(false);
  });
});
