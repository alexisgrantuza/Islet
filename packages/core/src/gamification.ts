import { addDays } from './time';
import type { Effort, LevelProgress, MascotStage, Priority, StreakState } from './types';

export const XP_BY_EFFORT: Record<Effort, number> = { S: 10, M: 25, L: 50 };
export const PRIORITY_MULTIPLIER: Record<Priority, number> = { low: 1, normal: 1, high: 1.25 };
export const STREAK_BONUS_PER_DAY = 0.05;
export const MAX_STREAK_BONUS_DAYS = 10;
export const STREAK_MILESTONES = [3, 7, 14, 30, 60, 100, 365];

export interface XpAward {
  xp: number;
  base: number;
  priorityMultiplier: number;
  streakMultiplier: number;
}

export function xpForCompletion(task: { effort: Effort; priority: Priority }, streakDays: number): XpAward {
  const base = XP_BY_EFFORT[task.effort];
  const priorityMultiplier = PRIORITY_MULTIPLIER[task.priority];
  const streakMultiplier = 1 + STREAK_BONUS_PER_DAY * Math.min(Math.max(streakDays, 0), MAX_STREAK_BONUS_DAYS);
  return {
    xp: Math.max(1, Math.round(base * priorityMultiplier * streakMultiplier)),
    base,
    priorityMultiplier,
    streakMultiplier,
  };
}

/** Cumulative XP required to reach `level` (level 1 starts at 0). */
export function xpToReachLevel(level: number): number {
  return 50 * level * (level - 1);
}

export function levelForXp(xp: number): number {
  const safe = Math.max(0, xp);
  let level = Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * safe) / 50)) / 2));
  while (xpToReachLevel(level + 1) <= safe) level++;
  while (level > 1 && xpToReachLevel(level) > safe) level--;
  return level;
}

export function levelProgress(xp: number): LevelProgress {
  const level = levelForXp(xp);
  const floor = xpToReachLevel(level);
  const span = xpToReachLevel(level + 1) - floor;
  const into = Math.max(0, xp) - floor;
  return { level, into, span, fraction: span === 0 ? 0 : into / span };
}

export function mascotStage(level: number): MascotStage {
  if (level >= 8) return 4;
  if (level >= 5) return 3;
  if (level >= 3) return 2;
  return 1;
}

export const STAGE_UNLOCKS: Record<MascotStage, { name: string; unlock: string }> = {
  1: { name: 'Sprout', unlock: 'a little sprout' },
  2: { name: 'Scout', unlock: 'a scarf' },
  3: { name: 'Hero', unlock: 'a cape' },
  4: { name: 'Legend', unlock: 'a crown' },
};

export function emptyStreak(): StreakState {
  return { current: 0, best: 0, lastDay: null };
}

/** Records a completion on `today`; same-day completions leave the streak untouched. */
export function advanceStreak(prev: StreakState, today: string): StreakState {
  if (prev.lastDay === today) return prev;
  const continues = prev.lastDay !== null && prev.lastDay === addDays(today, -1);
  const current = continues ? prev.current + 1 : 1;
  return { current, best: Math.max(prev.best, current), lastDay: today };
}

/** The streak as it stands on `today`, treating a missed day as a lapse. */
export function activeStreak(streak: StreakState, today: string): number {
  if (streak.lastDay === null) return 0;
  if (streak.lastDay === today || streak.lastDay === addDays(today, -1)) return streak.current;
  return 0;
}

/** True when a streak of at least two days survives only if something is completed today. */
export function streakAtRisk(streak: StreakState, today: string): boolean {
  return streak.lastDay !== null && streak.lastDay === addDays(today, -1) && streak.current >= 2;
}

export function isStreakMilestone(days: number): boolean {
  return STREAK_MILESTONES.includes(days);
}
