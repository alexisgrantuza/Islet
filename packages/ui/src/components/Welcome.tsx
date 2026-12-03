import { useState } from 'preact/hooks';
import { TOUR_TASK, extractTasksHeuristic } from '@islet/core';
import type { TabProps } from './tabs/types';
import { CheckIcon, SparkleIcon } from './icons';
import './welcome.css';

const sample = '# Getting started\n- [ ] ' + TOUR_TASK;

export function Welcome({ client, snapshot, report, onClose }: TabProps & { onClose: () => void }) {
  const { welcome, settings } = snapshot.state;
  const [name, setName] = useState(welcome.name);
  const [step, setStep] = useState(0);
  const [task, setTask] = useState('');
  const [saving, setSaving] = useState(false);
  const finish = async (completed: boolean) => {
    if (saving) return;
    setSaving(true);
    try {
      await client.finishWelcome(name.trim(), completed);
      onClose();
    } catch (error) {
      report(error);
      setSaving(false);
    }
  };
  const next = (e: Event) => {
    e.preventDefault();
    if (step === 2) return void finish(true);
    if (step === 1) {
      const [found] = extractTasksHeuristic({
        title: 'Getting started', text: sample, now: new Date(), timezone: settings.timezone, openTasks: [],
      });
      if (!found) return report(new Error('Couldn’t read the sample. You can skip the tour and use Tasks.'));
      setTask(found.title);
    }
    setStep(step + 1);
  };
  return (
    <form class="welcome" aria-label="Welcome to Islet" onSubmit={next}>
      <div class="welcome-step">
        <SparkleIcon size={15} /> QUICK TOUR · {step + 1} / 3
        <span aria-hidden="true">{[0, 1, 2].map((i) => <i key={i} class={i <= step ? 'lit' : ''} />)}</span>
      </div>
      {step === 0 && <>
        <h2>Meet your little buddy.</h2>
        <p>Turn notes into tasks, catch a merged pull request and celebrate a little win. I live right here at the top of your screen.</p>
        <label>Companion name
          <input value={name} maxLength={24} placeholder="Islet" autoComplete="off"
            onInput={(e) => setName(e.currentTarget.value)} onFocus={(e) => e.currentTarget.select()} />
        </label>
        <p class="welcome-hint">Click the island or press Ctrl + Shift + Space to open it.</p>
      </>}
      {step === 1 && <>
        <h2>Start with a note.</h2>
        <p>Paste a list in Notes or drop a text or Markdown file onto the island. Try this sample first.</p>
        <pre>{sample}</pre>
        <p class="welcome-hint">This sample runs offline. You can connect a model in Settings. A cloud model receives the notes you ask it to read.</p>
      </>}
      {step === 2 && <>
        <h2>One task found.</h2>
        <p>Review what {name.trim() || 'Islet'} found. When you import your own notes, you can edit each task and choose which ones to keep.</p>
        <div class="welcome-task"><CheckIcon size={18} />{task}</div>
        <p class="welcome-hint">{welcome.status === 'completed' ? 'You already earned the tour reward. Your progress stays the same.' : 'Complete this task to earn XP and start your streak.'}</p>
      </>}
      <div class="welcome-actions">
        <button type="button" class="btn btn-ghost" disabled={saving} onClick={() => void finish(false)}>Skip tour</button>
        <button type="submit" class="btn" disabled={saving}>{['Try a sample note', 'Find my task', 'Complete the tour'][step]}</button>
      </div>
    </form>
  );
}
