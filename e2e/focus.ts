import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import electronPath from 'electron';
import { _electron as electron, type Browser, type Page } from 'playwright';
import { createService } from '../packages/server/src/index';
import { launch, serveStatic } from './lib.mjs';

const uiDir = resolve('packages/ui/dist');
const problems: string[] = [];
const viewport = { width: 640, height: 660 };

function watch(page: Page) {
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (error) => problems.push(String(error)));
}

function action(page: Page, name: string) {
  return page.locator(`.focus-timer [data-focus-action="${name}"]`).click();
}

function timer(page: Page, status: string, kind = 'focus') {
  return page.locator(`.focus-timer[data-status="${status}"][data-kind="${kind}"]`).waitFor();
}

async function linkedFocus(browser: Browser, dataDir: string) {
  let now = new Date(2026, 11, 3, 12).getTime();
  const options = { dataDir, uiDir, port: 0, env: {}, autoPoll: false, clock: () => new Date(now) };
  const page = await browser.newPage({ viewport });
  watch(page);
  let service = await createService(options);
  const state = () => service.engine.snapshot().state;
  const advance = async (seconds: number) => {
    now += seconds * 1000;
    await page.clock.setFixedTime(now);
    service.engine.tick();
  };
  try {
    await page.clock.setFixedTime(now);
    await page.goto(service.url);
    await page.locator('.pill').click();
    await page.getByRole('button', { name: 'Skip tour' }).click();
    const task = 'Review the launch notes';
    await page.getByLabel('Add a task').fill(task);
    await page.getByRole('button', { name: 'Add task' }).click();
    const row = page.locator('.task').filter({ hasText: task });
    await row.locator('.row-focus[data-focus-task]').click();
    await page.locator('.focus-preset').filter({ hasText: 'Custom' }).click();
    for (const field of ['focusMinutes', 'breakMinutes', 'goalMinutes']) {
      await page.locator(`.focus-setup input[name="${field}"]`).fill('1');
    }
    await page.locator('.focus-setup input[name="reminders"]').uncheck();
    await page.screenshot({ path: 'e2e/out/focus-setup.png' });
    await action(page, 'start');
    await timer(page, 'running');
    const session = state().focus.current!;
    assert.equal(session.taskId, state().tasks[0]!.id);
    assert.equal(session.taskTitle, task);
    assert.equal(session.durationMs, 60_000);
    assert.equal(state().focus.preferences.reminders, false);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    const pill = page.locator('.cluster[data-mode="collapsed"] .pill-countdown');
    await pill.filter({ hasText: '01:00' }).waitFor();
    await advance(20);
    await pill.filter({ hasText: '00:40' }).waitFor();
    await page.screenshot({ path: 'e2e/out/focus-pill.png', animations: 'disabled', clip: { x: 180, y: 0, width: 280, height: 84 } });
    const pause = page.getByRole('button', { name: 'Pause timer' });
    await pause.click();
    await page.getByRole('button', { name: 'Resume timer' }).click();
    await pause.waitFor();
    await page.locator('.pill').click();
    await action(page, 'pause');
    await timer(page, 'paused');
    assert.equal(state().focus.current!.elapsedMs, 20_000);

    await page.goto('about:blank');
    await service.stop();
    now += 3_600_000;
    service = await createService(options);
    await page.clock.setFixedTime(now);
    await page.goto(service.url);
    await page.locator('.pill').click();
    await timer(page, 'paused');
    assert.equal(state().focus.current!.id, session.id);
    assert.equal(await page.locator('.focus-clock').innerText(), '00:40');
    assert.equal(state().focus.preferences.goalMinutes, 1);
    await action(page, 'resume');
    await timer(page, 'running');
    await advance(39);
    await page.locator('.focus-clock').filter({ hasText: '00:01' }).waitFor();
    await advance(1);
    await timer(page, 'completed');
    assert.equal(state().tasks[0]!.status, 'open');
    assert.equal(state().progress.totalCompleted, 0);
    assert.equal(state().progress.xp, 15);
    assert.equal(state().focus.current!.goalXp, 15);
    assert.equal(state().focus.history.length, 1);
    assert.equal(await page.locator('.focus-hint').count(), 0);
    await page.locator('.focus-today').filter({ hasText: /1\s*\/\s*1 min.*1 session/ }).waitFor();
    assert.equal(await row.locator('.task-focus-minutes').innerText(), '1 min');
    await page.screenshot({ path: 'e2e/out/focus-complete.png' });
    await action(page, 'complete-task');
    await page.locator('.done-list').waitFor();
    assert.equal(state().tasks[0]!.status, 'done');
    const xp = state().progress.xp;
    assert.ok(xp > 15);
    await action(page, 'break');
    await timer(page, 'running', 'break');
    assert.equal(state().focus.current!.durationMs, 60_000);
    await action(page, 'stop');
    await page.locator('.focus-launch').waitFor();
    assert.equal(state().focus.current, null);
    assert.equal(state().focus.history.length, 2);
    assert.equal(state().focus.history.find((s) => s.kind === 'break')?.status, 'cancelled');
    assert.equal(state().progress.xp, xp);
    console.log('ok  linked focus, pill, pause across restart, daily goal, separate task completion and skipped break');
  } finally {
    await page.close();
    await service.stop();
  }
}

async function demoFocus(browser: Browser) {
  const { server, port } = await serveStatic(uiDir);
  const page = await browser.newPage({ viewport });
  watch(page);
  try {
    await page.clock.install({ time: new Date(2026, 11, 3, 12) });
    await page.goto(`http://127.0.0.1:${port}/?demo`);
    await page.locator('.pill').click();
    await page.locator('.focus-launch').click();
    await page.locator('.focus-preset').filter({ hasText: '50 / 10' }).click();
    await action(page, 'preferences');
    await page.locator('.focus-launch').click();
    await page.locator('.focus-preset[aria-pressed="true"]').filter({ hasText: '50 / 10' }).waitFor();
    await action(page, 'start');
    await timer(page, 'running');
    await page.clock.fastForward(50 * 60_000);
    await timer(page, 'completed');
    await page.locator('.focus-hint').waitFor();
    await action(page, 'break');
    await timer(page, 'running', 'break');
    assert.match(await page.locator('.focus-clock').innerText(), /^(10:00|09:5\d)$/);
    await page.clock.fastForward(10 * 60_000);
    await timer(page, 'completed', 'break');
    await action(page, 'again');
    await timer(page, 'running');
    await page.clock.fastForward(50 * 60_000);
    await timer(page, 'completed');
    await action(page, 'finish');
    await page.locator('.focus-launch .focus-today').filter({ hasText: /100\s*\/.*2 sessions/ }).waitFor();
    console.log('ok  standalone demo, saved 50/10 preset, completed break and two focus sessions');
  } finally {
    await page.close();
    server.close();
  }
}

async function desktopFocus(userData: string) {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value && !/^(ISLET_|ANTHROPIC_API_KEY$|ELECTRON_RUN_AS_NODE$)/i.test(name)) env[name] = value;
  }
  const open = () => electron.launch({
    executablePath: electronPath as unknown as string,
    args: ['packages/desktop', '--no-sandbox', '--disable-gpu', `--user-data-dir=${userData}`],
    env,
    timeout: 60_000,
  });
  const app = await open();
  try {
    const page = await app.firstWindow();
    watch(page);
    await page.locator('.pill').click();
    await page.getByRole('button', { name: 'Skip tour' }).click();
    await page.locator('.focus-launch').click();
    await page.locator('.focus-preset').filter({ hasText: '25 / 5' }).click();
    await action(page, 'start');
    await timer(page, 'running');
    await app.evaluate(({ powerMonitor }) => powerMonitor.emit('suspend'));
    await timer(page, 'paused');
    await action(page, 'resume');
    await timer(page, 'running');
  } finally {
    await app.close();
  }
  const restarted = await open();
  try {
    const page = await restarted.firstWindow();
    watch(page);
    await page.locator('.pill').click();
    await timer(page, 'paused');
    assert.match(await page.locator('.focus-clock').innerText(), /^(25:00|24:\d\d)$/);
    await action(page, 'stop');
    await page.locator('.focus-launch').waitFor();
    console.log('ok  Windows Electron, suspend, resume, running timer recovered paused after relaunch and stopped');
  } finally {
    await restarted.close();
  }
}

const root = await mkdtemp(join(tmpdir(), 'islet-focus-'));
try {
  const browser = await launch();
  try {
    await linkedFocus(browser, join(root, 'service'));
    await demoFocus(browser);
  } finally {
    await browser.close();
  }
  if (process.platform === 'win32') await desktopFocus(join(root, 'desktop'));
  assert.deepEqual(problems, []);
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
}
