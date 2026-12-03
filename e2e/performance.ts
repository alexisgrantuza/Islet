// After npm run build, run npx tsx e2e/performance.ts. Keep the pointer away from the pill during sampling.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import electronPath from 'electron';
import { _electron as electron, type ElectronApplication, type Page } from 'playwright';

const round = (n: number) => Number(n.toFixed(2));
const summarize = (values: number[]) => ({
  mean: round(values.reduce((sum, value) => sum + value, 0) / values.length),
  min: round(Math.min(...values)),
  max: round(Math.max(...values)),
});

async function measure(app: ElectronApplication, page: Page, phase: 'idle' | 'focus') {
  const metrics = () => app.evaluate(({ app }) => {
    const processes = app.getAppMetrics();
    return {
      cpuPercent: processes.reduce((sum, p) => sum + p.cpu.percentCPUUsage, 0),
      workingSetMiB: processes.reduce((sum, p) => sum + p.memory.workingSetSize, 0) / 1024,
    };
  });
  await sleep(10_000);
  await metrics(); // Electron reports CPU usage since the previous call. Discard the warm-up interval.
  const samples = [];
  for (let i = 0; i < 15; i++) {
    await sleep(2000);
    const { cpuPercent, workingSetMiB } = await metrics();
    const state = await page.evaluate(() => {
      const cluster = document.querySelector<HTMLElement>('.cluster')!;
      return cluster.dataset.timer ?? cluster.dataset.idle ?? cluster.dataset.mode;
    });
    if (phase === 'focus') assert.equal(state, 'focus', 'the timer must keep running throughout the sample');
    samples.push({ state, cpuPercent: round(cpuPercent), workingSetMiB: round(workingSetMiB) });
  }
  console.log(JSON.stringify({
    phase,
    cpuPercent: summarize(samples.map((s) => s.cpuPercent)),
    workingSetMiB: summarize(samples.map((s) => s.workingSetMiB)),
    samples,
  }));
}

const userData = await mkdtemp(join(tmpdir(), 'islet-performance-'));
let app: ElectronApplication | undefined;
try {
  const started = performance.now();
  app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: ['packages/desktop', `--user-data-dir=${userData}`],
    timeout: 60_000,
  });
  const page = await app.firstWindow();
  await page.waitForSelector('.pill', { state: 'visible' });
  const startupMs = Math.round(performance.now() - started);
  const display = await app.evaluate(({ screen }) => {
    const { size, scaleFactor } = screen.getPrimaryDisplay();
    return { ...size, scaleFactor };
  });
  console.log(JSON.stringify({ startupMs, platform: process.platform, display }));
  await measure(app, page, 'idle');

  const status = await page.evaluate(async () => {
    const token = document.querySelector<HTMLMetaElement>('meta[name="islet-token"]')!.content;
    const response = await fetch('/api/focus', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-islet-token': token },
      body: JSON.stringify({ type: 'start', preferences: { focusMinutes: 25, breakMinutes: 5, goalMinutes: 120, reminders: true } }),
    });
    return response.status;
  });
  assert.ok(status >= 200 && status < 300, `starting focus returned HTTP ${status}`);
  await page.waitForSelector('.cluster[data-timer="focus"]', { state: 'attached' });
  await measure(app, page, 'focus');
} finally {
  try {
    await app?.close();
  } finally {
    await rm(userData, { recursive: true, force: true, maxRetries: 3 });
  }
}
