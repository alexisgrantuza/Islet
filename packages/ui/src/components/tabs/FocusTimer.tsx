import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { focusToday, formatFocusTime } from '@islet/core';
import type { FocusAction, FocusPreferences, FocusSession, Task } from '@islet/core';
import { useFocusRemaining } from '../../useFocusRemaining';
import { CheckIcon, ChevronIcon, ClockIcon, XIcon } from '../icons';
import type { TabProps } from './types';
import './focus-timer.css';

interface FocusTimerProps extends TabProps {
  visible: boolean;
  setup: { taskId?: string } | null;
  onSetup: (target: { taskId?: string } | null) => void;
  onComplete: (task: Task) => void;
  leaving: ReadonlySet<string>;
}

export function FocusTimer({ snapshot, client, report, visible, setup, onSetup, onComplete, leaving }: FocusTimerProps) {
  const { focus, tasks } = snapshot.state;
  const { current, preferences } = focus;
  const today = focusToday(focus, snapshot.derived.today);
  const taskId = current ? current.taskId : setup?.taskId;
  const task = taskId ? tasks.find((t) => t.id === taskId && t.status === 'open') : undefined;
  const [busy, setBusy] = useState(false);
  const timer = useRef<HTMLElement>(null);
  const restoreFocus = useRef(false);

  useLayoutEffect(() => {
    if (setup && (current || (setup.taskId && !task))) onSetup(null);
  }, [setup, current, task, onSetup]);

  useLayoutEffect(() => {
    if (!visible || !timer.current) return;
    if (setup && !current) {
      timer.current.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
      timer.current.scrollIntoView({ block: 'nearest' });
    } else if (restoreFocus.current && !busy) {
      restoreFocus.current = false;
      timer.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    }
  }, [setup, current?.id, current?.status, visible, busy]);

  function closeSetup() {
    restoreFocus.current = true;
    onSetup(null);
  }

  async function send(action: FocusAction) {
    if (busy) return;
    setBusy(true);
    restoreFocus.current = true;
    try {
      await client.focus(action);
      if (action.type === 'start' || action.type === 'preferences') onSetup(null);
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }

  const summary = (
    <span class="focus-today">
      Today · {today.minutes} / {preferences.goalMinutes} min · {today.sessions} {today.sessions === 1 ? 'session' : 'sessions'}
    </span>
  );

  return (
    <section class="focus-timer" aria-label="Focus timer" ref={timer}
      data-status={current?.status ?? (setup ? 'setup' : 'idle')} data-kind={current?.kind}>
      {current ? (
        <SessionControls session={current} visible={visible} busy={busy} task={task}
          reminders={preferences.reminders} send={send} onComplete={onComplete}
          leaving={!!task && leaving.has(task.id)} />
      ) : setup ? (
        <FocusSetup preferences={preferences} task={task} busy={busy} onClose={closeSetup} send={send} />
      ) : (
        <button type="button" class="focus-launch" onClick={() => onSetup({})}>
          <span class="focus-heading"><ClockIcon /> Focus</span>
          {summary}
          <ChevronIcon size={14} />
          <span class="xp-bar focus-meter" aria-hidden="true">
            <i style={{ width: `${Math.min(100, today.minutes / preferences.goalMinutes * 100)}%` }} />
          </span>
        </button>
      )}
      {current && summary}
    </section>
  );
}

const presets = [
  { focusMinutes: 25, breakMinutes: 5 },
  { focusMinutes: 50, breakMinutes: 10 },
];

interface SetupProps {
  preferences: FocusPreferences;
  task?: Task;
  busy: boolean;
  onClose: () => void;
  send: (action: FocusAction) => void;
}

function FocusSetup({ preferences, task, busy, onClose, send }: SetupProps) {
  const [preset, setPreset] = useState(() => presets.find((p) =>
    p.focusMinutes === preferences.focusMinutes && p.breakMinutes === preferences.breakMinutes));

  return (
    <form class="focus-setup" aria-label="Set focus timer" onKeyDown={(event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (!busy && !event.isComposing) onClose();
    }} onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const next = {
        focusMinutes: preset?.focusMinutes ?? Number(fields.get('focusMinutes')),
        breakMinutes: preset?.breakMinutes ?? Number(fields.get('breakMinutes')),
        goalMinutes: Number(fields.get('goalMinutes')),
        reminders: fields.has('reminders'),
      };
      if (event.submitter?.dataset.focusAction === 'preferences') send({ type: 'preferences', preferences: next });
      else send({ type: 'start', taskId: task?.id, preferences: next });
    }}>
      <div class="focus-line">
        <strong class="focus-heading"><ClockIcon /> Focus timer</strong>
        <button type="button" class="icon-btn ghost" aria-label="Cancel focus setup" onClick={onClose} disabled={busy}>
          <XIcon size={14} />
        </button>
      </div>
      {task && <div class="focus-task" title={task.title}>{task.title}</div>}
      <fieldset disabled={busy}>
        <legend>Focus / break (min)</legend>
        <div class="focus-presets">
          {presets.map((p) => (
            <button type="button" key={p.focusMinutes} class="focus-preset" aria-pressed={preset === p} onClick={() => setPreset(p)}>
              {p.focusMinutes} / {p.breakMinutes}
            </button>
          ))}
          <button type="button" class="focus-preset" aria-pressed={!preset} onClick={() => setPreset(undefined)}>Custom</button>
        </div>
        {!preset && (
          <div class="focus-durations">
            <label>Focus (min)
              <input name="focusMinutes" type="number" required min={1} max={180} defaultValue={preferences.focusMinutes} />
            </label>
            <label>Break (min)
              <input name="breakMinutes" type="number" required min={1} max={60} defaultValue={preferences.breakMinutes} />
            </label>
          </div>
        )}
        <label class="focus-line">Daily goal (min)
          <input name="goalMinutes" type="number" required min={1} max={1440} defaultValue={preferences.goalMinutes} />
        </label>
        <label class="focus-line focus-reminders">Water and stretch reminders
          <input name="reminders" type="checkbox" defaultChecked={preferences.reminders} />
        </label>
        <div class="focus-actions">
          <button type="submit" class="btn btn-primary" data-focus-action="start">Start focus</button>
          <button type="submit" class="btn btn-ghost" data-focus-action="preferences">Save settings</button>
        </div>
      </fieldset>
    </form>
  );
}

function FocusClock({ session, visible }: { session: FocusSession; visible: boolean }) {
  const remaining = useFocusRemaining(session, visible);
  const percent = (1 - remaining / session.durationMs) * 100;
  const label = session.kind === 'focus' ? 'Focus' : 'Break';
  return (
    <>
      <div class="focus-line">
        <strong class="focus-heading" role="status">
          <ClockIcon /> {label}{session.status === 'paused' && ' paused'}
        </strong>
        <strong class="focus-clock" role="timer">{formatFocusTime(remaining)}</strong>
      </div>
      <div class="xp-bar focus-meter" role="progressbar" aria-label={`${label} progress`} aria-valuenow={Math.floor(percent)}>
        <i style={{ width: `${percent}%` }} />
      </div>
    </>
  );
}

interface SessionProps {
  session: FocusSession;
  visible: boolean;
  busy: boolean;
  task?: Task;
  reminders: boolean;
  send: (action: FocusAction) => void;
  onComplete: (task: Task) => void;
  leaving: boolean;
}

function SessionControls({ session, visible, busy, task, reminders, send, onComplete, leaving }: SessionProps) {
  const { id, kind, status } = session;
  const complete = status === 'completed';
  const paused = status === 'paused';
  const isFocus = kind === 'focus';
  const title = task?.title ?? session.taskTitle;
  const reward = session.xp + session.goalXp;
  const action = (type: 'pause' | 'resume' | 'stop' | 'break' | 'again' | 'finish', label: string, primary = false) => (
    <button type="button" class={`btn btn-small ${primary ? 'btn-primary' : 'btn-ghost'}`}
      disabled={busy} data-focus-action={type} onClick={() => send({ type, id })}>{label}</button>
  );
  return (
    <>
      {complete ? (
        <div class="focus-line">
          <strong class="focus-heading" role="status"><CheckIcon /> {isFocus ? 'Focus' : 'Break'} complete</strong>
          <span>{session.durationMs / 60_000} min{reward > 0 && <span class="chip xp">+{reward} XP</span>}</span>
        </div>
      ) : <FocusClock session={session} visible={visible} />}
      {title && (
        <div class="focus-line">
          <span class="focus-task" title={title}>{title}</span>
          {complete && isFocus && task && (
            <button type="button" class="link-btn" data-focus-action="complete-task"
              disabled={busy || leaving} onClick={() => onComplete(task)}>Mark task done</button>
          )}
        </div>
      )}
      {reminders && (isFocus ? complete : !complete) && <span class="focus-hint">Take a stretch and drink some water.</span>}
      <div class="focus-actions">
        {complete ? (
          <>
            {isFocus && action('break', `Start ${session.breakMinutes} min break`, true)}
            {action('again', 'Focus again', !isFocus)}
            {action('finish', 'Finish')}
          </>
        ) : (
          <>
            {paused ? action('resume', 'Resume', true) : action('pause', 'Pause', true)}
            {action('stop', 'Stop')}
          </>
        )}
      </div>
    </>
  );
}
