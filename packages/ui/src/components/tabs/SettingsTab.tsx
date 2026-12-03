import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { IDLE_BEHAVIORS, MOTION_STYLES } from '@islet/core';
import type { IdleBehavior, MotionStyle, Settings } from '@islet/core';
import type { ConfigPatch, ConfigStatus } from '../../client';
import { desktop } from '../../desktop';
import { BellIcon, BranchIcon, BriefcaseIcon, CalendarIcon, ChevronUpIcon, ClockIcon, KeyIcon, MoonIcon, SlidersIcon, SparkleIcon, VolumeIcon } from '../icons';
import { playChime, unlockAudio } from '../../sound';
import { AiConnection } from './AiConnection';
import type { TabProps } from './types';

const BOLDNESS = {
  cautious: { autoCompleteAt: 0.95, askAt: 0.6 },
  balanced: { autoCompleteAt: 0.85, askAt: 0.5 },
  bold: { autoCompleteAt: 0.7, askAt: 0.4 },
} as const;
type Boldness = keyof typeof BOLDNESS;

const IDLE_LABEL: Record<IdleBehavior, string> = {
  stay: 'Stay visible',
  shrink: 'Doze in a small pill',
  hide: 'Slide away',
};

const IDLE_DELAYS: Array<[number, string]> = [
  [15, '15 seconds'],
  [30, '30 seconds'],
  [60, '1 minute'],
  [120, '2 minutes'],
  [300, '5 minutes'],
];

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

export function SettingsTab({ snapshot, client, report, onReplay, reviewPending }: TabProps & { onReplay: () => void; reviewPending: boolean }) {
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
        <div class="setting-row">
          <span class="setting-icon"><SparkleIcon size={16} /></span>
          <span class="setting-text">
            <strong>Meet your companion</strong>
            <small>{reviewPending ? 'Finish reviewing your note to replay the tour.' : 'Rename your buddy or try the sample note.'}</small>
          </span>
          <button type="button" class="btn btn-small btn-ghost" onClick={onReplay} disabled={reviewPending}>Replay tour</button>
        </div>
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
        <Toggle
          icon={<SparkleIcon size={16} />}
          label="Islets at play"
          description="While a note takes a while to read, a few small islets come out, go round the island and chat. Off in professional mode, in focus mode and with Simple motion."
          checked={settings.islets}
          onChange={(islets) => update({ islets })}
        />
      </section>

      <section aria-label="Sound and notifications">
        <h3 class="section-title">Sound and notifications</h3>
        <Toggle
          icon={<VolumeIcon size={16} />}
          label="Sound"
          description="A short chime with each message, different for done, question and warning. Focus mode keeps it quiet."
          checked={settings.sound}
          onChange={(sound) => {
            unlockAudio();
            update({ sound });
          }}
        />
        {settings.sound && (
          <div class="setting-row volume-row">
            <span class="setting-icon spacer" aria-hidden="true" />
            <label class="setting-text" for="volume">
              <strong>Volume</strong>
            </label>
            <input
              id="volume"
              type="range"
              min="0.1"
              max="1"
              step="0.05"
              value={settings.soundVolume}
              onChange={(e) => update({ soundVolume: Number((e.target as HTMLInputElement).value) })}
              aria-label="Volume"
            />
            <button
              type="button"
              class="btn btn-ghost btn-small"
              onClick={() => {
                unlockAudio();
                playChime('done', settings.soundVolume);
              }}
            >
              Play
            </button>
          </div>
        )}
        <Toggle
          icon={<BellIcon size={16} />}
          label="Desktop banners"
          description="Show urgent messages as a system notification when you are not looking at the island."
          checked={settings.banners}
          onChange={(banners) => {
            if (banners && !desktop && typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission();
            update({ banners });
          }}
        />
      </section>

      <section aria-label="When idle">
        <h3 class="section-title">When idle</h3>
        <label class="setting-row">
          <span class="setting-icon">
            <ChevronUpIcon size={16} />
          </span>
          <span class="setting-text">
            <strong>When nothing is happening</strong>
            <small>The mascot dozes off in a smaller pill. Slide away tucks the island behind the top edge, and a hover or any message brings it back.</small>
          </span>
          <select value={settings.idle} onChange={(e) => update({ idle: (e.target as HTMLSelectElement).value as IdleBehavior })}>
            {IDLE_BEHAVIORS.map((b) => (
              <option key={b} value={b}>
                {IDLE_LABEL[b]}
              </option>
            ))}
          </select>
        </label>
        {settings.idle !== 'stay' && (
          <label class="setting-row">
            <span class="setting-icon">
              <ClockIcon size={16} />
            </span>
            <span class="setting-text">
              <strong>After</strong>
            </span>
            <select value={String(settings.idleSeconds)} onChange={(e) => update({ idleSeconds: Number((e.target as HTMLSelectElement).value) })}>
              {IDLE_DELAYS.some(([s]) => s === settings.idleSeconds) ? null : <option value={settings.idleSeconds}>{settings.idleSeconds} seconds</option>}
              {IDLE_DELAYS.map(([s, label]) => (
                <option key={s} value={s}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>

      <section aria-label="Behaviour">
        <h3 class="section-title">Behaviour</h3>
        <label class="setting-row">
          <span class="setting-icon">
            <SlidersIcon size={16} />
          </span>
          <span class="setting-text">
            <strong>How bold should I be?</strong>
            <small>Bold suggests more matches. Only a clear GitHub link can finish a task automatically. Meetings always need your OK.</small>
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
              You are in the browser demo: everything runs here with the offline parser and sample data. In the desktop app you can connect a model (Claude, or any
              local or hosted one), GitHub and Google Calendar.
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
  const [drafts, setDrafts] = useState({ anthropicApiKey: '', llmApiKey: '', githubToken: '', icalUrl: '' });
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
      <AiConnection config={config} saving={saving} save={save} client={client} report={report} onChange={onChange} />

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
