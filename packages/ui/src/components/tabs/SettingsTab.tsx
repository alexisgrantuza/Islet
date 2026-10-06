import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { MOTION_STYLES } from '@islet/core';
import type { MotionStyle, Settings } from '@islet/core';
import type { ConfigPatch, ConfigStatus } from '../../client';
import { desktop } from '../../desktop';
import { BranchIcon, BriefcaseIcon, CalendarIcon, ClockIcon, KeyIcon, MoonIcon, SlidersIcon, SparkleIcon } from '../icons';
import type { TabProps } from './types';

const BOLDNESS = {
  cautious: { autoCompleteAt: 0.95, askAt: 0.6 },
  balanced: { autoCompleteAt: 0.85, askAt: 0.5 },
  bold: { autoCompleteAt: 0.7, askAt: 0.4 },
} as const;
type Boldness = keyof typeof BOLDNESS;

const MOTION_LABEL: Record<MotionStyle, string> = {
  random: 'Surprise me',
  suck: 'Pulled in',
  slash: 'Slash',
  punch: 'Punch',
  simple: 'Simple',
};

const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 · most capable' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 · faster, cheaper' },
  { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5 · fastest' },
];

const REMINDER_HOURS = [
  { value: -1, label: 'Off' },
  { value: 17, label: '5 pm' },
  { value: 18, label: '6 pm' },
  { value: 19, label: '7 pm' },
  { value: 20, label: '8 pm' },
  { value: 21, label: '9 pm' },
];

function boldnessOf(s: Settings): Boldness | 'custom' {
  const match = (Object.keys(BOLDNESS) as Boldness[]).find(
    (key) => Math.abs(BOLDNESS[key].autoCompleteAt - s.autoCompleteAt) < 0.01 && Math.abs(BOLDNESS[key].askAt - s.askAt) < 0.01,
  );
  return match ?? 'custom';
}

export function SettingsTab({ snapshot, client, report }: TabProps) {
  const settings = snapshot.state.settings;
  const [config, setConfig] = useState<ConfigStatus | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    client
      .getConfig()
      .then((value) => {
        if (!cancelled) setConfig(value);
      })
      .catch(report)
      .finally(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [client, report]);

  const update = (patch: Partial<Settings>) => client.setSettings(patch).catch(report);
  const boldness = boldnessOf(settings);

  return (
    <div class="tab settings-tab">
      <section aria-label="Personality">
        <h3 class="section-title">Personality</h3>
        <Toggle
          icon={<BriefcaseIcon size={16} />}
          label="Professional mode"
          description="Calmer animations, plain wording, no confetti."
          checked={settings.professionalMode}
          onChange={(professionalMode) => update({ professionalMode })}
        />
        <Toggle
          icon={<MoonIcon size={16} />}
          label="Focus mode"
          description="The mascot sleeps and updates wait for you."
          checked={settings.focusMode}
          onChange={(focusMode) => update({ focusMode })}
        />
      </section>

      <section aria-label="Animation">
        <h3 class="section-title">Animation</h3>
        <label class="setting-row">
          <span class="setting-icon">
            <SparkleIcon size={16} />
          </span>
          <span class="setting-text">
            <strong>How the mascot returns</strong>
            <small>Leaving always stretches out of the pill. Pick how it comes back in, or keep it simple.</small>
          </span>
          <select value={settings.motion} onChange={(e) => update({ motion: (e.target as HTMLSelectElement).value as MotionStyle })}>
            {MOTION_STYLES.map((style) => (
              <option key={style} value={style}>
                {MOTION_LABEL[style]}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section aria-label="Behaviour">
        <h3 class="section-title">Behaviour</h3>
        <label class="setting-row">
          <span class="setting-icon">
            <SlidersIcon size={16} />
          </span>
          <span class="setting-text">
            <strong>How bold should I be?</strong>
            <small>Cautious asks before completing anything. Bold completes more on its own (you can always undo).</small>
          </span>
          <select
            value={boldness}
            onChange={(e) => {
              const key = (e.target as HTMLSelectElement).value as Boldness;
              if (key in BOLDNESS) update(BOLDNESS[key]);
            }}
          >
            <option value="cautious">Cautious</option>
            <option value="balanced">Balanced</option>
            <option value="bold">Bold</option>
            {boldness === 'custom' && <option value="custom">Custom</option>}
          </select>
        </label>
        <label class="setting-row">
          <span class="setting-icon">
            <ClockIcon size={16} />
          </span>
          <span class="setting-text">
            <strong>Streak reminder</strong>
            <small>A nudge in the evening when a streak is about to end.</small>
          </span>
          <select value={settings.streakReminderHour} onChange={(e) => update({ streakReminderHour: Number((e.target as HTMLSelectElement).value) })}>
            {REMINDER_HOURS.map((h) => (
              <option key={h.value} value={h.value}>
                {h.label}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section aria-label="Connections">
        <h3 class="section-title">Connections</h3>
        {config ? (
          <Connections config={config} onChange={setConfig} client={client} report={report} />
        ) : (
          loaded && (
            <p class="muted-note">
              You are in the browser demo: everything runs here with the offline parser and sample data. In the desktop app you can connect Claude, GitHub and Google
              Calendar.
            </p>
          )
        )}
      </section>

      {desktop && (
        <section aria-label="App">
          <h3 class="section-title">App</h3>
          <button type="button" class="btn btn-ghost" onClick={() => desktop?.quit()}>
            Quit Islet
          </button>
        </section>
      )}
      {config && <p class="muted-note">Your data lives in {config.dataDir}. Note text is never stored, only a short preview.</p>}
    </div>
  );
}

function Toggle({
  icon,
  label,
  description,
  checked,
  onChange,
}: {
  icon: ComponentChildren;
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label class="setting-row">
      <span class="setting-icon">{icon}</span>
      <span class="setting-text">
        <strong>{label}</strong>
        <small>{description}</small>
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} />
      <span class="switch" aria-hidden="true" />
    </label>
  );
}

function Connections({
  config,
  onChange,
  client,
  report,
}: {
  config: ConfigStatus;
  onChange: (next: ConfigStatus) => void;
  client: TabProps['client'];
  report: TabProps['report'];
}) {
  const [drafts, setDrafts] = useState({ anthropicApiKey: '', githubToken: '', icalUrl: '' });
  const [saving, setSaving] = useState(false);
  const [checked, setChecked] = useState(false);

  const save = async (patch: ConfigPatch, clear?: keyof typeof drafts) => {
    setSaving(true);
    try {
      onChange(await client.setConfig(patch));
      if (clear) setDrafts((d) => ({ ...d, [clear]: '' }));
    } catch (error) {
      report(error);
    } finally {
      setSaving(false);
    }
  };

  const field = (key: keyof typeof drafts, placeholder: string) => (
    <input
      type="password"
      value={drafts[key]}
      onInput={(e) => setDrafts((d) => ({ ...d, [key]: (e.target as HTMLInputElement).value }))}
      placeholder={placeholder}
      autocomplete="off"
      spellcheck={false}
      aria-label={placeholder}
    />
  );

  return (
    <div class="connections">
      <div class="connection">
        <div class="connection-head">
          <span class="connection-icon">
            <SparkleIcon size={14} />
          </span>
          <strong>Claude</strong>
          <span class={`status ${config.anthropic.configured ? 'ok' : ''}`}>
            {config.anthropic.configured ? `Connected${config.anthropic.source === 'env' ? ' (environment)' : ''}` : 'Offline parser'}
          </span>
        </div>
        <p>Reads your notes and decides whether events mean a task is done.</p>
        <form
          class="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (drafts.anthropicApiKey.trim()) void save({ anthropicApiKey: drafts.anthropicApiKey.trim() }, 'anthropicApiKey');
          }}
        >
          {field('anthropicApiKey', config.anthropic.configured ? 'Replace API key' : 'Anthropic API key')}
          <button type="submit" class="btn btn-primary" disabled={saving || !drafts.anthropicApiKey.trim()}>
            Save
          </button>
          {config.anthropic.source === 'file' && (
            <button type="button" class="btn btn-ghost" disabled={saving} onClick={() => void save({ anthropicApiKey: null })}>
              Remove
            </button>
          )}
        </form>
        <label class="select-row">
          <span>Model</span>
          <select value={config.anthropic.model} onChange={(e) => void save({ model: (e.target as HTMLSelectElement).value })}>
            {MODELS.some((m) => m.id === config.anthropic.model) ? null : <option value={config.anthropic.model}>{config.anthropic.model}</option>}
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <small>Your key stays on this computer and is only sent to Anthropic.</small>
      </div>

      <div class="connection">
        <div class="connection-head">
          <span class="connection-icon">
            <BranchIcon size={14} />
          </span>
          <strong>GitHub</strong>
          <span class={`status ${config.github.configured ? 'ok' : ''}`}>
            {config.github.configured ? (config.github.login ? `Connected as ${config.github.login}` : 'Connected') : 'Not connected'}
          </span>
        </div>
        <p>Notices when your pull requests are merged and your issues are closed.</p>
        <form
          class="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (drafts.githubToken.trim()) void save({ githubToken: drafts.githubToken.trim() }, 'githubToken');
          }}
        >
          {field('githubToken', config.github.configured ? 'Replace access token' : 'Personal access token')}
          <button type="submit" class="btn btn-primary" disabled={saving || !drafts.githubToken.trim()}>
            Save
          </button>
          {config.github.source === 'file' && (
            <button type="button" class="btn btn-ghost" disabled={saving} onClick={() => void save({ githubToken: null })}>
              Remove
            </button>
          )}
        </form>
        <small>A fine-grained token with read-only access to pull requests and issues is enough.</small>
      </div>

      <div class="connection">
        <div class="connection-head">
          <span class="connection-icon">
            <CalendarIcon size={14} />
          </span>
          <strong>Google Calendar</strong>
          <span class={`status ${config.calendar.configured ? 'ok' : ''}`}>{config.calendar.configured ? 'Connected' : 'Not connected'}</span>
        </div>
        <p>Notices when meetings end, so call and meeting tasks can complete themselves.</p>
        <form
          class="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (drafts.icalUrl.trim()) void save({ icalUrl: drafts.icalUrl.trim() }, 'icalUrl');
          }}
        >
          {field('icalUrl', config.calendar.configured ? 'Replace secret iCal address' : 'Secret address in iCal format')}
          <button type="submit" class="btn btn-primary" disabled={saving || !drafts.icalUrl.trim()}>
            Save
          </button>
          {config.calendar.source === 'file' && (
            <button type="button" class="btn btn-ghost" disabled={saving} onClick={() => void save({ icalUrl: null })}>
              Remove
            </button>
          )}
        </form>
        <small>In Google Calendar open Settings, pick your calendar, then Integrate calendar and copy the secret address in iCal format.</small>
      </div>

      <button
        type="button"
        class="btn btn-ghost"
        onClick={() => {
          setChecked(true);
          client.pollNow().catch(report);
        }}
      >
        <KeyIcon size={14} /> {checked ? 'Checking…' : 'Check connections now'}
      </button>
    </div>
  );
}
