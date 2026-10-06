import type { IslandNotification, NotificationAction } from './types';

export type NotificationDraft = Omit<IslandNotification, 'id' | 'createdAt'>;

export interface Voice {
  professional: boolean;
  pick<T>(options: readonly T[]): T;
}

const OPEN: NotificationAction = { id: 'open', label: 'Open', intent: 'secondary' };
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function tasksExtracted(
  v: Voice,
  p: { noteTitle: string; count: number; duplicates: number; soonest?: { title: string; dueLabel: string }; agentSummary?: string },
): NotificationDraft {
  const base = { kind: 'tasks-extracted', mood: 'chatty', priority: 1, ttlMs: 7000, confetti: false } as const;

  if (p.count === 0) {
    const text = v.professional
      ? `No tasks found in “${p.noteTitle}”.`
      : `I read “${p.noteTitle}” but found no tasks. Bullets or a checklist help me spot them.`;
    return { ...base, priority: 0, text, actions: [] };
  }

  let text: string;
  if (p.agentSummary && !v.professional) {
    text = p.agentSummary;
  } else if (v.professional) {
    text = `${plural(p.count, 'task')} extracted from “${p.noteTitle}”.`;
    if (p.soonest) text += ` Next due: ${p.soonest.title} (${p.soonest.dueLabel}).`;
  } else {
    text = `Found ${plural(p.count, 'task')} in “${p.noteTitle}”.`;
    if (p.soonest) text += ` “${p.soonest.title}” is due ${p.soonest.dueLabel}.`;
  }
  if (p.duplicates > 0) text += ` Skipped ${plural(p.duplicates, 'duplicate')}.`;
  return { ...base, text, actions: [{ id: 'open', label: 'Review', intent: 'primary' }] };
}

export function taskCompleted(
  v: Voice,
  p: {
    taskId: string;
    title: string;
    xp: number;
    byIntegration: boolean;
    eventLabel?: string;
    newLevel?: number;
    unlock?: string;
    streakMilestone?: number;
  },
): NotificationDraft {
  const cheer = v.pick(['Nice!', 'Boom.', 'Crushed it.', 'One down.', 'Lovely.']);
  let text: string;
  if (p.byIntegration && p.eventLabel) {
    text = v.professional ? `${p.eventLabel}. Marked “${p.title}” done.` : `${p.eventLabel}. I marked “${p.title}” done.`;
  } else {
    text = v.professional ? `Completed “${p.title}”.` : `${cheer} “${p.title}” is done.`;
  }
  // The XP award is shown as a badge next to the message, so it is not repeated in the text.
  if (p.newLevel !== undefined) {
    text += v.professional
      ? ` Level ${p.newLevel} reached.`
      : ` Level ${p.newLevel}!${p.unlock ? ` You unlocked ${p.unlock}.` : ''}`;
  }
  if (p.streakMilestone !== undefined) {
    text += v.professional ? ` ${p.streakMilestone}-day streak.` : ` ${p.streakMilestone}-day streak, keep it going!`;
  }
  const big = p.newLevel !== undefined || p.streakMilestone !== undefined;
  return {
    kind: 'task-completed',
    mood: 'celebrating',
    text,
    priority: 1,
    xp: p.xp,
    confetti: !v.professional,
    ttlMs: big ? 7000 : 5200,
    actions: p.byIntegration ? [{ id: 'undo', label: 'Undo', intent: 'secondary' }] : [],
    ref: { taskId: p.taskId },
    dedupeKey: `completed:${p.taskId}`,
  };
}

export function completionProposal(
  v: Voice,
  p: { proposalId: string; taskId: string; title: string; eventLabel: string },
): NotificationDraft {
  return {
    kind: 'completion-proposal',
    mood: 'chatty',
    text: v.professional ? `${p.eventLabel}. Mark “${p.title}” done?` : `${p.eventLabel}. Is “${p.title}” done?`,
    priority: 2,
    ttlMs: 15000,
    confetti: false,
    actions: [
      { id: 'accept', label: v.professional ? 'Mark done' : 'Yes, done', intent: 'primary' },
      { id: 'reject', label: 'Not yet', intent: 'secondary' },
    ],
    ref: { taskId: p.taskId, proposalId: p.proposalId },
    dedupeKey: `proposal:${p.proposalId}`,
  };
}

export function deadline(v: Voice, p: { taskId: string; title: string; minutes: number }): NotificationDraft {
  const when = p.minutes <= 1 ? 'right now' : `in ${p.minutes} min`;
  return {
    kind: 'deadline',
    mood: 'alert',
    text: v.professional ? `“${p.title}” is due ${when}.` : `Heads up: “${p.title}” is due ${when}.`,
    priority: 2,
    ttlMs: 9000,
    confetti: false,
    actions: [{ id: 'complete', label: 'Done', intent: 'primary' }, OPEN],
    ref: { taskId: p.taskId },
    dedupeKey: `deadline:${p.taskId}`,
  };
}

export function overdue(v: Voice, p: { taskId: string; title: string }): NotificationDraft {
  return {
    kind: 'overdue',
    mood: 'alert',
    text: v.professional ? `“${p.title}” is overdue.` : `“${p.title}” just slipped past its deadline.`,
    priority: 2,
    ttlMs: 9000,
    confetti: false,
    actions: [{ id: 'complete', label: 'Done', intent: 'primary' }, OPEN],
    ref: { taskId: p.taskId },
    dedupeKey: `overdue:${p.taskId}`,
  };
}

export function streakRisk(v: Voice, p: { days: number }): NotificationDraft {
  return {
    kind: 'streak-risk',
    mood: 'alert',
    text: v.professional
      ? `Your ${p.days}-day streak ends tonight. Complete one task to keep it.`
      : `Your ${p.days}-day streak ends tonight. One quick task keeps it alive.`,
    priority: 2,
    ttlMs: 9000,
    confetti: false,
    actions: [{ id: 'open', label: 'Pick a task', intent: 'primary' }],
    dedupeKey: 'streak-risk',
  };
}

export function degraded(v: Voice): NotificationDraft {
  return {
    kind: 'degraded',
    mood: 'chatty',
    text: v.professional
      ? 'The AI connection is unreachable. Using basic task parsing for now.'
      : "I can't reach the AI right now, so I'm using basic parsing for a bit.",
    priority: 0,
    ttlMs: 6000,
    confetti: false,
    actions: [],
    dedupeKey: 'degraded',
  };
}

export function digest(v: Voice, p: { completed: number; held: number }): NotificationDraft {
  const bits = [p.completed > 0 ? `${plural(p.completed, 'task')} completed` : '', `${plural(p.held, 'update')} waiting`].filter(Boolean);
  return {
    kind: 'digest',
    mood: 'chatty',
    text: v.professional ? `While in focus: ${bits.join(', ')}.` : `Welcome back! While you focused: ${bits.join(', ')}.`,
    priority: 1,
    ttlMs: 7000,
    confetti: false,
    actions: [{ id: 'open', label: 'See activity', intent: 'primary' }],
    dedupeKey: 'digest',
  };
}

export function batchCompleted(v: Voice, p: { count: number; xp: number; source: string }): NotificationDraft {
  return {
    kind: 'task-completed',
    mood: 'celebrating',
    text: v.professional
      ? `${plural(p.count, 'task')} completed from ${p.source}.`
      : `${p.source} was busy: ${plural(p.count, 'task')} done.`,
    priority: 1,
    xp: p.xp,
    confetti: !v.professional,
    ttlMs: 6500,
    actions: [{ id: 'open', label: 'See activity', intent: 'primary' }],
  };
}

export function info(text: string, mood: IslandNotification['mood'] = 'chatty'): NotificationDraft {
  return { kind: 'info', mood, text, priority: 0, ttlMs: 5000, confetti: false, actions: [] };
}
