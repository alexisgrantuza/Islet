import { dayKey, dueDay, dueToEpoch } from '@islet/core';
import type { Task } from '@islet/core';

export type DueTone = 'overdue' | 'today' | 'later';

export interface TaskGroups {
  overdue: Task[];
  today: Task[];
  upcoming: Task[];
  anytime: Task[];
  done: Task[];
}

const PRIORITY_RANK = { high: 0, normal: 1, low: 2 } as const;

export function dueTone(due: string, now: Date, timezone: string): DueTone {
  if (dueToEpoch(due, timezone) < now.getTime()) return 'overdue';
  return dueDay(due) === dayKey(now, timezone) ? 'today' : 'later';
}

export function groupTasks(tasks: Task[], now: Date, timezone: string, doneLimit = 8): TaskGroups {
  const groups: TaskGroups = { overdue: [], today: [], upcoming: [], anytime: [], done: [] };
  for (const task of tasks) {
    if (task.status === 'done') groups.done.push(task);
    else if (task.status === 'open') {
      if (!task.due) groups.anytime.push(task);
      else {
        const tone = dueTone(task.due, now, timezone);
        (tone === 'overdue' ? groups.overdue : tone === 'today' ? groups.today : groups.upcoming).push(task);
      }
    }
  }
  const byDue = (a: Task, b: Task) =>
    (a.due ? dueToEpoch(a.due, timezone) : Infinity) - (b.due ? dueToEpoch(b.due, timezone) : Infinity) ||
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
    a.createdAt.localeCompare(b.createdAt);
  for (const key of ['overdue', 'today', 'upcoming', 'anytime'] as const) groups[key].sort(byDue);
  groups.done = groups.done
    .sort((a, b) => (b.completion?.at ?? '').localeCompare(a.completion?.at ?? ''))
    .slice(0, doneLimit);
  return groups;
}

export function relativeTime(iso: string, now: number = Date.now()): string {
  const seconds = Math.round((now - Date.parse(iso)) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function hostOf(link: string): string {
  try {
    const url = new URL(link);
    if (url.hostname === 'github.com') {
      const m = /^\/([^/]+\/[^/]+)\/(?:pull|issues)\/(\d+)/.exec(url.pathname);
      if (m) return `${m[1]}#${m[2]}`;
    }
    return url.hostname.replace(/^www\./, '');
  } catch {
    return link;
  }
}
