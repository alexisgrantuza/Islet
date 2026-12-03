import type { ActivityItem } from '@islet/core';
import { relativeTime } from '../../format';
import { useNow } from '../../motion';
import { CheckIcon, ClockIcon, FlameIcon, NoteIcon, PlusIcon, PulseIcon, SparkleIcon, UndoIcon, XIcon } from '../icons';
import type { TabProps } from './types';

const KIND: Record<ActivityItem['kind'], { icon: typeof CheckIcon; tone: string }> = {
  task: { icon: CheckIcon, tone: 'good' },
  'focus-ended': { icon: ClockIcon, tone: 'good' },
  note: { icon: NoteIcon, tone: 'info' },
  'tasks-extracted': { icon: NoteIcon, tone: 'info' },
  'task-completed': { icon: CheckIcon, tone: 'good' },
  'completion-proposal': { icon: SparkleIcon, tone: 'violet' },
  deadline: { icon: ClockIcon, tone: 'warn' },
  overdue: { icon: ClockIcon, tone: 'danger' },
  'streak-risk': { icon: FlameIcon, tone: 'warn' },
  digest: { icon: PulseIcon, tone: 'info' },
  degraded: { icon: PulseIcon, tone: 'warn' },
  info: { icon: PulseIcon, tone: 'info' },
};

function iconFor(item: ActivityItem): { icon: typeof CheckIcon; tone: string } {
  if (item.kind === 'task') {
    if (item.text.startsWith('Added')) return { icon: PlusIcon, tone: 'info' };
    if (item.text.startsWith('Reopened')) return { icon: UndoIcon, tone: 'warn' };
    if (item.text.startsWith('Dismissed')) return { icon: XIcon, tone: 'muted' };
  }
  return KIND[item.kind];
}

export function ActivityTab({ snapshot }: TabProps) {
  const now = useNow(60_000);
  const { activity } = snapshot.state;
  if (activity.length === 0) {
    return (
      <div class="tab">
        <div class="empty">
          <p>
            <strong>Nothing yet.</strong> Everything I do on your behalf shows up here, with the reason, so you can always check my work.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div class="tab activity-tab">
      <ul class="list activity">
        {activity.slice(0, 60).map((item) => {
          const { icon: Icon, tone } = iconFor(item);
          return (
            <li key={item.id} class={`activity-row tone-${tone}`}>
              <span class="activity-icon">
                <Icon size={13} />
              </span>
              <div class="activity-main">
                <div>{item.text}</div>
                {item.detail && <small>{item.detail}</small>}
              </div>
              <time>{relativeTime(item.at, now.getTime())}</time>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
