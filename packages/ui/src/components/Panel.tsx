import { STAGE_UNLOCKS } from '@islet/core';
import { useState } from 'preact/hooks';
import { Welcome } from './Welcome';
import type { Snapshot } from '@islet/core';
import type { IsletClient } from '../client';
import type { IslandController, Tab } from '../controller';
import { dueTone } from '../format';
import { useNow } from '../motion';
import { FlameIcon, ListIcon, NoteIcon, PulseIcon, SlidersIcon, XIcon } from './icons';
import { ActivityTab } from './tabs/ActivityTab';
import { NotesTab } from './tabs/NotesTab';
import { SettingsTab } from './tabs/SettingsTab';
import { TasksTab } from './tabs/TasksTab';

const TABS: Array<{ id: Tab; label: string; icon: typeof ListIcon }> = [
  { id: 'tasks', label: 'Tasks', icon: ListIcon },
  { id: 'notes', label: 'Notes', icon: NoteIcon },
  { id: 'activity', label: 'Activity', icon: PulseIcon },
  { id: 'settings', label: 'Settings', icon: SlidersIcon },
];

export function Panel({ c, client, snapshot }: { c: IslandController; client: IsletClient; snapshot: Snapshot }) {
  const { state, derived: d } = snapshot;
  const [tour, setTour] = useState(client.mode === 'server' && state.welcome.status === 'new');
  const [retrying, setRetrying] = useState(false);
  const showTour = tour && !c.notePreview;
  const now = useNow();
  const attention =
    state.proposals.filter((p) => p.status === 'pending').length +
    state.tasks.filter((t) => t.status === 'open' && t.due && dueTone(t.due, now, state.settings.timezone) === 'overdue').length;
  const tabProps = { snapshot, client, report: c.report };
  const timerInTasks = c.notification?.kind === 'focus-ended' && c.tab === 'tasks';
  const bubble = c.busyLabel ?? (timerInTasks ? undefined : c.notification?.text);

  return (
    <div class="panel">
      <header class="panel-head">
        <span class="panel-mascot-gap" aria-hidden="true" />
        <div class="panel-id">
          <div class="panel-title">
            <span class="buddy-name">{state.welcome.name}</span>
            <span class="stage-name">Lv {d.level} · {STAGE_UNLOCKS[d.stage].name}</span>
          </div>
          <div
            class="xp-bar"
            role="progressbar"
            aria-label="Progress to the next level"
            aria-valuemin={0}
            aria-valuemax={d.levelProgress.span}
            aria-valuenow={d.levelProgress.into}
          >
            <i style={{ width: `${Math.round(d.levelProgress.fraction * 100)}%` }} />
          </div>
          <div class="xp-meta">
            {d.levelProgress.into} / {d.levelProgress.span} XP to level {d.level + 1}
          </div>
        </div>
        <div class="streak-chip" data-risk={d.streakAtRisk || undefined} title={d.streakAtRisk ? 'Complete a task today to keep your streak' : 'Days in a row with a finished task'}>
          <FlameIcon size={16} />
          <b>{d.streakDays}</b>
          <span>{d.streakDays === 1 ? 'day' : 'days'}</span>
        </div>
        <button type="button" class="icon-btn" aria-label="Close" onClick={c.closePanel}>
          <XIcon size={16} />
        </button>
      </header>

      {bubble && (
        <div class={`panel-bubble mood-${c.mood}`}>
          <span class="bubble-text">{bubble}</span>
          {!c.busyLabel && c.notification?.xp !== undefined && <span class="xp-chip small">+{c.notification.xp} XP</span>}
          {!c.busyLabel && c.notification && c.notification.kind !== 'focus-ended' && c.notification.actions.length > 0 && (
            <span class="bubble-actions">
              {c.notification.actions.map((a) => (
                <button key={a.id} type="button" class={`btn btn-small ${a.intent === 'primary' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => c.runAction(c.notification!, a)}>
                  {a.label}
                </button>
              ))}
            </span>
          )}
        </div>
      )}
      {c.error && (
        <div class="panel-banner danger" role="alert">
          {c.error}
          <button type="button" class="icon-btn ghost" aria-label="Dismiss message" onClick={c.clearError}>
            <XIcon size={12} />
          </button>
        </div>
      )}
      {!c.online && <div class="panel-banner">Lost contact with the local agent. Reconnecting…</div>}
      {snapshot.runtime.saveFailed && (
        <div class="panel-banner danger" role="alert">
          <span>Changes aren’t saved. Keep Islet open while we retry.</span>
          <button type="button" class="btn btn-small btn-ghost" disabled={retrying} onClick={() => {
            setRetrying(true);
            client.retrySave().catch(c.report).finally(() => setRetrying(false));
          }}>{retrying ? 'Retrying…' : 'Retry save'}</button>
        </div>
      )}

      {showTour && <Welcome {...tabProps} onClose={() => { setTour(false); c.setTab('tasks'); }} />}

      <nav class="tabs" role="tablist" aria-label="Sections" hidden={showTour}>
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={c.tab === id}
            aria-controls={`panel-${id}`}
            class="tab-btn"
            onClick={() => c.setTab(id)}
          >
            <Icon size={15} />
            <span>{label}</span>
            {id === 'tasks' && attention > 0 && <i class="badge">{attention}</i>}
          </button>
        ))}
      </nav>

      <div class="tab-body" hidden={showTour}>
        <section role="tabpanel" id="panel-tasks" aria-labelledby="tab-tasks" hidden={c.tab !== 'tasks'}>
          <TasksTab {...tabProps} visible={c.panelOpen && c.tab === 'tasks' && !showTour} />
        </section>
        <section role="tabpanel" id="panel-notes" aria-labelledby="tab-notes" hidden={c.tab !== 'notes'}>
          <NotesTab {...tabProps} preview={c.notePreview} setPreview={(preview) => {
            setTour(false);
            c.setNotePreview(preview);
          }} />
        </section>
        <section role="tabpanel" id="panel-activity" aria-labelledby="tab-activity" hidden={c.tab !== 'activity'}>
          <ActivityTab {...tabProps} />
        </section>
        <section role="tabpanel" id="panel-settings" aria-labelledby="tab-settings" hidden={c.tab !== 'settings'}>
          <SettingsTab {...tabProps} onReplay={() => setTour(true)} reviewPending={Boolean(c.notePreview)} />
        </section>
      </div>
    </div>
  );
}
