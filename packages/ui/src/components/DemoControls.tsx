import { useState } from 'preact/hooks';
import { SCENARIOS } from '@islet/core';
import type { Scenario } from '@islet/core';
import type { IsletClient } from '../client';
import type { IslandController } from '../controller';

/** Floating buttons that stage the situations the agent normally reacts to on its own. */
export function DemoControls({ client, c }: { client: IsletClient; c: IslandController }) {
  const [open, setOpen] = useState(() => window.innerWidth >= 720);
  const [running, setRunning] = useState<Scenario | null>(null);
  const settings = c.snapshot?.state.settings;

  const run = async (scenario: Scenario) => {
    setRunning(scenario);
    try {
      await client.simulate(scenario);
    } catch (error) {
      c.report(error);
    } finally {
      setRunning(null);
    }
  };

  return (
    <aside class="demo" data-open={open}>
      <button type="button" class="demo-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span class="demo-dot" /> {client.mode === 'demo' ? 'Demo controls' : 'Dev controls'}
      </button>
      {open && (
        <div class="demo-body">
          <p>
            {client.mode === 'demo'
              ? 'Nothing here is real or saved. Each button stages something the agent would normally notice by itself.'
              : 'Connected to the local agent. These buttons inject events as if an integration had reported them.'}
          </p>
          <div class="demo-grid">
            {SCENARIOS.map((s) => (
              <button key={s.id} type="button" class="demo-btn" disabled={running !== null} onClick={() => run(s.id)}>
                <strong>{s.label}</strong>
                <small>{s.hint}</small>
              </button>
            ))}
          </div>
          <div class="demo-toggles">
            <label>
              <input
                type="checkbox"
                checked={settings?.professionalMode ?? false}
                onChange={(e) => client.setSettings({ professionalMode: (e.target as HTMLInputElement).checked }).catch(c.report)}
              />
              Professional mode
            </label>
            <label>
              <input
                type="checkbox"
                checked={settings?.focusMode ?? false}
                onChange={(e) => client.setSettings({ focusMode: (e.target as HTMLInputElement).checked }).catch(c.report)}
              />
              Focus mode
            </label>
          </div>
          <a class="demo-link" href="#gallery">
            View all mascot states
          </a>
        </div>
      )}
    </aside>
  );
}
