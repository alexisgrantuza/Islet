import { useMemo, useState } from 'preact/hooks';
import { XP_BY_EFFORT, eventLabel, formatDue } from '@islet/core';
import type { Task } from '@islet/core';
import { dueTone, groupTasks, hostOf } from '../../format';
import { useNow } from '../../motion';
import { Mascot } from '../../mascot/Mascot';
import { CheckIcon, LinkIcon, PlusIcon, SparkleIcon, UndoIcon, XIcon } from '../icons';
import type { TabProps } from './types';

const EFFORT_LABEL = { S: 'Quick', M: 'Medium', L: 'Big' } as const;

export function TasksTab({ snapshot, client, report }: TabProps) {
  const { state, derived } = snapshot;
  const timezone = state.settings.timezone;
  const now = useNow();
  const groups = useMemo(() => groupTasks(state.tasks, now, timezone), [state.tasks, now, timezone]);
  const suggestions = state.proposals.filter((p) => p.status === 'pending');
  const [draft, setDraft] = useState('');
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set());

  const openCount = groups.overdue.length + groups.today.length + groups.upcoming.length + groups.anytime.length;

  const submit = (event: Event) => {
    event.preventDefault();
    const title = draft.trim();
    if (!title) return;
    setDraft('');
    client.addTask({ title, parse: true }).catch(report);
  };

  const complete = (task: Task) => {
    setLeaving((s) => new Set(s).add(task.id));
    window.setTimeout(() => {
      client
        .completeTask(task.id)
        .catch(report)
        .finally(() =>
          setLeaving((s) => {
            const next = new Set(s);
            next.delete(task.id);
            return next;
          }),
        );
    }, 300);
  };

  const row = (task: Task) => (
    <TaskRow
      key={task.id}
      task={task}
      now={now}
      timezone={timezone}
      leaving={leaving.has(task.id)}
      onComplete={() => complete(task)}
      onDismiss={() => client.dismissTask(task.id).catch(report)}
    />
  );

  return (
    <div class="tab tasks-tab">
      <form class="quick-add" onSubmit={submit}>
        <input
          type="text"
          value={draft}
          onInput={(e) => setDraft((e.target as HTMLInputElement).value)}
          placeholder="Add a task… try “Call Dana tomorrow 3pm”"
          aria-label="Add a task"
          maxLength={200}
        />
        <button type="submit" class="btn btn-primary btn-icon" aria-label="Add task" disabled={!draft.trim()}>
          <PlusIcon size={16} />
        </button>
      </form>

      {suggestions.length > 0 && (
        <section aria-label="Suggestions">
          <h3 class="section-title">
            <SparkleIcon size={12} /> Suggestions <span class="count">{suggestions.length}</span>
          </h3>
          <ul class="list">
            {suggestions.map((p) => {
              const task = state.tasks.find((t) => t.id === p.taskId);
              if (!task) return null;
              return (
                <li class="suggestion" key={p.id}>
                  <div class="suggestion-text">
                    <strong>{eventLabel(p.event)}</strong>
                    <span>
                      Is “{task.title}” done?
                    </span>
                    <small>
                      {p.rationale} · {Math.round(p.confidence * 100)}% sure
                    </small>
                  </div>
                  <div class="suggestion-actions">
                    <button type="button" class="btn btn-primary" onClick={() => client.resolveProposal(p.id, true).catch(report)}>
                      Yes, done
                    </button>
                    <button type="button" class="btn btn-ghost" onClick={() => client.resolveProposal(p.id, false).catch(report)}>
                      Not yet
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {groups.overdue.length > 0 && <Section title="Overdue" tone="danger" tasks={groups.overdue} render={row} />}
      {groups.today.length > 0 && <Section title="Today" tasks={groups.today} render={row} />}
      {groups.upcoming.length > 0 && <Section title="Upcoming" tasks={groups.upcoming} render={row} />}
      {groups.anytime.length > 0 && <Section title="Anytime" tasks={groups.anytime} render={row} />}

      {openCount === 0 && suggestions.length === 0 && (
        <div class="empty">
          <Mascot mood="idle" stage={derived.stage} size={64} calm={state.settings.professionalMode} />
          <p>
            <strong>All clear.</strong> Add a task above, or drop meeting notes into the Notes tab and I will pull out the action items.
          </p>
        </div>
      )}

      {groups.done.length > 0 && (
        <details class="done-list">
          <summary>
            Completed <span class="count">{groups.done.length}</span>
          </summary>
          <ul class="list">
            {groups.done.map((task) => (
              <li class="done-row" key={task.id}>
                <CheckIcon size={14} class="done-check" />
                <span class="done-title">{task.title}</span>
                {task.completion && <span class="chip xp">+{task.completion.xp} XP</span>}
                <button type="button" class="link-btn" onClick={() => client.reopenTask(task.id).catch(report)}>
                  <UndoIcon size={12} /> Undo
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Section({ title, tone, tasks, render }: { title: string; tone?: 'danger'; tasks: Task[]; render: (t: Task) => preact.JSX.Element }) {
  return (
    <section aria-label={title}>
      <h3 class={`section-title ${tone ?? ''}`}>
        {title} <span class="count">{tasks.length}</span>
      </h3>
      <ul class="list">{tasks.map(render)}</ul>
    </section>
  );
}

function TaskRow({
  task,
  now,
  timezone,
  leaving,
  onComplete,
  onDismiss,
}: {
  task: Task;
  now: Date;
  timezone: string;
  leaving: boolean;
  onComplete: () => void;
  onDismiss: () => void;
}) {
  const tone = task.due ? dueTone(task.due, now, timezone) : null;
  const owner = task.details?.split('\n').find((line) => line.startsWith('Owner:'));
  return (
    <li class={`task ${leaving ? 'leaving' : ''}`} data-priority={task.priority}>
      <button type="button" class="check" aria-label={`Mark “${task.title}” done`} onClick={onComplete} disabled={leaving}>
        <CheckIcon size={14} />
      </button>
      <div class="task-main">
        <div class="task-title">{task.title}</div>
        <div class="task-meta">
          {task.due && <span class={`chip due ${tone}`}>{formatDue(task.due, now, timezone)}</span>}
          <span class="chip effort" title={`Base reward ${XP_BY_EFFORT[task.effort]} XP, before streak bonus`}>
            {EFFORT_LABEL[task.effort]} · {XP_BY_EFFORT[task.effort]} XP
          </span>
          {task.priority === 'high' && <span class="chip prio">High priority</span>}
          {owner && <span class="chip owner">{owner.replace('Owner: ', '')}</span>}
          {task.links.slice(0, 1).map((link) => (
            <span class="chip link" key={link}>
              <LinkIcon size={11} /> {hostOf(link)}
            </span>
          ))}
        </div>
      </div>
      <button type="button" class="icon-btn ghost row-dismiss" aria-label={`Remove “${task.title}”`} onClick={onDismiss}>
        <XIcon size={14} />
      </button>
    </li>
  );
}
