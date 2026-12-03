import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { XP_BY_EFFORT, eventLabel, formatDue } from '@islet/core';
import type { Task } from '@islet/core';
import { dueTone, groupTasks, hostOf } from '../../format';
import { useNow } from '../../motion';
import { Mascot } from '../../mascot/Mascot';
import { CheckIcon, ClockIcon, LinkIcon, PlusIcon, SparkleIcon, UndoIcon, XIcon } from '../icons';
import { FocusTimer } from './FocusTimer';
import { EFFORT_LABEL, TaskEditor } from './TaskEditor';
import type { TabProps } from './types';

export function TasksTab({ snapshot, client, report, visible }: TabProps & { visible: boolean }) {
  const { state, derived } = snapshot;
  const timezone = state.settings.timezone;
  const now = useNow();
  const groups = useMemo(() => groupTasks(state.tasks, now, timezone), [state.tasks, now, timezone]);
  const suggestions = state.proposals.filter((p) => p.status === 'pending' && state.tasks.some((t) => t.id === p.taskId && t.status === 'open'));
  const dismissed = state.tasks.filter((task) => task.status === 'dismissed').reverse();
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [focusSetup, setFocusSetup] = useState<{ taskId?: string } | null>(null);
  const minutesByTask = useMemo(() => {
    const minutes = new Map<string, number>();
    for (const session of state.focus.history) {
      if (!session.taskId || session.kind !== 'focus' || session.status !== 'completed') continue;
      minutes.set(session.taskId, (minutes.get(session.taskId) ?? 0) + session.durationMs / 60_000);
    }
    return minutes;
  }, [state.focus.history]);
  const list = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<string | null>(null);
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set());

  useLayoutEffect(() => {
    if (editing || !list.current || !returnFocus.current) return;
    const buttons = list.current.querySelectorAll<HTMLButtonElement>('[data-edit-task]');
    const target = Array.from(buttons).find((button) => button.dataset.editTask === returnFocus.current);
    (target ?? list.current.querySelector('input'))?.focus();
    returnFocus.current = null;
  }, [editing]);

  if (editing) {
    return (
      <TaskEditor task={editing} client={client} report={report} onClose={() => {
        returnFocus.current = editing.id;
        setEditing(null);
      }} />
    );
  }

  const openCount = groups.overdue.length + groups.today.length + groups.upcoming.length + groups.anytime.length;

  const submit = async (event: Event) => {
    event.preventDefault();
    const title = draft.trim();
    if (!title || adding) return;
    setAdding(true);
    try {
      await client.addTask({ title, parse: true });
      setDraft('');
    } catch (error) {
      report(error);
    } finally {
      setAdding(false);
    }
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
      focusMinutes={minutesByTask.get(task.id)}
      onFocus={state.focus.current ? undefined : () => setFocusSetup({ taskId: task.id })}
      onEdit={() => setEditing(task)}
      onComplete={() => complete(task)}
      onDismiss={() => client.dismissTask(task.id).catch(report)}
    />
  );

  return (
    <div class="tab tasks-tab" ref={list}>
      <form class="quick-add" onSubmit={submit}>
        <input
          type="text"
          value={draft}
          readOnly={adding}
          onInput={(e) => setDraft((e.target as HTMLInputElement).value)}
          placeholder="Add a task… try “Call Dana tomorrow 3pm”"
          aria-label="Add a task"
          maxLength={200}
        />
        <button type="submit" class="btn btn-primary btn-icon" aria-label="Add task" disabled={adding || !draft.trim()}>
          <PlusIcon size={16} />
        </button>
      </form>

      <FocusTimer snapshot={snapshot} client={client} report={report} visible={visible}
        setup={focusSetup} onSetup={setFocusSetup} onComplete={complete} leaving={leaving} />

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
            {dismissed.length > 0 ? (
              <><strong>No open tasks.</strong> Add one above or restore a task from Dismissed below.</>
            ) : groups.done.length > 0 ? (
              <><strong>All clear.</strong> You can undo a completion below or add your next task above.</>
            ) : (
              <><strong>Start with one task.</strong> Type a reminder above or use Notes to turn meeting notes into tasks.</>
            )}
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
                <span class="done-title" title={task.title}>{task.title}</span>
                <TaskMinutes minutes={minutesByTask.get(task.id)} />
                {task.completion && <span class="chip xp">+{task.completion.xp} XP</span>}
                <button type="button" class="link-btn" onClick={() => client.reopenTask(task.id).catch(report)}>
                  <UndoIcon size={12} /> Undo
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {dismissed.length > 0 && (
        <details class="done-list dismissed-list">
          <summary>
            Dismissed <span class="count">{dismissed.length}</span>
          </summary>
          <ul class="list">
            {dismissed.map((task) => (
              <li class="done-row" key={task.id}>
                <span class="done-title" title={task.title}>{task.title}</span>
                <TaskMinutes minutes={minutesByTask.get(task.id)} />
                <button type="button" class="link-btn" aria-label={`Restore “${task.title}”`}
                  onClick={() => client.restoreTask(task.id).catch(report)}>
                  <UndoIcon size={12} /> Restore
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

function TaskMinutes({ minutes }: { minutes?: number }) {
  if (!minutes) return null;
  return <span class="chip task-focus-minutes" title="Total completed focus time"><ClockIcon size={11} /> {minutes} min</span>;
}

function TaskRow({
  task,
  now,
  timezone,
  leaving,
  focusMinutes,
  onFocus,
  onEdit,
  onComplete,
  onDismiss,
}: {
  task: Task;
  now: Date;
  timezone: string;
  leaving: boolean;
  focusMinutes?: number;
  onFocus?: () => void;
  onEdit: () => void;
  onComplete: () => void;
  onDismiss: () => void;
}) {
  const tone = task.due ? dueTone(task.due, now, timezone) : null;
  const owner = task.details?.split('\n').find((line) => line.startsWith('Owner:'));
  return (
    <li class={`task ${leaving ? 'leaving' : ''}`} data-priority={task.priority}>
      <button type="button" class="check" aria-label={`Mark “${task.title}” done`} onClick={onComplete} disabled={leaving}>
        <CheckIcon size={12} />
      </button>
      <div class="task-main">
        <div class="task-title">{task.title}</div>
        <div class="task-meta">
          {task.due && <span class={`chip due ${tone}`}>{formatDue(task.due, now, timezone)}</span>}
          <span class="chip effort" title={`Base reward ${XP_BY_EFFORT[task.effort]} XP, before streak bonus`}>
            {EFFORT_LABEL[task.effort]} · {XP_BY_EFFORT[task.effort]} XP
          </span>
          <TaskMinutes minutes={focusMinutes} />
          {task.priority === 'high' && <span class="chip prio">High priority</span>}
          {owner && <span class="chip owner">{owner.replace('Owner: ', '')}</span>}
          {task.links.slice(0, 1).map((link) => (
            <span class="chip link" key={link}>
              <LinkIcon size={11} /> {hostOf(link)}
            </span>
          ))}
        </div>
      </div>
      <div class="task-actions">
        {onFocus && (
          <button type="button" class="icon-btn ghost row-focus" aria-label={`Focus on “${task.title}”`} title="Focus on this task"
            data-focus-task={task.id} onClick={onFocus} disabled={leaving}>
            <ClockIcon size={15} />
          </button>
        )}
        <button type="button" class="icon-btn ghost row-edit" aria-label={`Edit “${task.title}”`} title="Edit task"
          data-edit-task={task.id} onClick={onEdit} disabled={leaving}>
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m15 5 4 4M4 16 17 3a2.8 2.8 0 0 1 4 4L8 20l-5 1z" />
          </svg>
        </button>
        <button type="button" class="icon-btn ghost row-dismiss" aria-label={`Remove “${task.title}”`} title="Dismiss task"
          onClick={onDismiss} disabled={leaving}>
          <XIcon size={14} />
        </button>
      </div>
    </li>
  );
}
