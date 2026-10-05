import { STAGE_UNLOCKS } from '@islet/core';
import type { Snapshot } from '@islet/core';
import type { IsletClient } from '../client';
import type { IslandController, Tab } from '../controller';
import { dueTone } from '../format';
import { Mascot } from '../mascot/Mascot';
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
  const calm = state.settings.professionalMode;
  const now = useNow();
  const attention =
    state.proposals.filter((p) => p.status === 'pending').length +
    state.tasks.filter((t) => t.status === 'open' && t.due && dueTone(t.due, now, state.settings.timezone) === 'overdue').length;
  const tabProps = { snapshot, client, report: c.report };
  const bubble = c.busyLabel ?? c.notification?.text;

  return (
    <div class="panel">
      <header class="panel-head">
        <Mascot mood={c.mood} stage={d.stage} size={54} calm={calm} />
        <div class="panel-id">
          <div class="panel-title">
            Level {d.level} <span class="stage-name">{STAGE_UNLOCKS[d.stage].name}</span>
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
          {!c.busyLabel && c.notification && c.notification.actions.length > 0 && (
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

      <nav class="tabs" role="tablist" aria-label="Sections">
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

      <div class="tab-body">
        <section role="tabpanel" id="panel-tasks" aria-labelledby="tab-tasks" hidden={c.tab !== 'tasks'}>
          <TasksTab {...tabProps} />
        </section>
        <section role="tabpanel" id="panel-notes" aria-labelledby="tab-notes" hidden={c.tab !== 'notes'}>
          <NotesTab {...tabProps} />
        </section>
        <section role="tabpanel" id="panel-activity" aria-labelledby="tab-activity" hidden={c.tab !== 'activity'}>
          <ActivityTab {...tabProps} />
        </section>
        <section role="tabpanel" id="panel-settings" aria-labelledby="tab-settings" hidden={c.tab !== 'settings'}>
          <SettingsTab {...tabProps} />
        </section>
      </div>
    </div>
  );
}
