import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createService } from '../packages/server/src/index';
import { FileStorage } from '../packages/server/src/store';
import { launch } from './lib.mjs';

const browser = await launch();
const dataDir = await mkdtemp(join(tmpdir(), 'islet-beta-'));
const options = { dataDir, port: 0, autoPoll: false, env: {}, uiDir: resolve('packages/ui/dist') };
const service = await createService(options);
const save = FileStorage.prototype.save;
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 660 } });
  page.setDefaultTimeout(8000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const tab = (name: string) => page.getByRole('tab', { name });
  const shot = (name: string) => page.screenshot({ path: 'e2e/out/beta-' + name + '.png' });
  await page.goto(service.url);
  await page.locator('.pill').click();
  await page.getByLabel('Companion name').fill('Pip');
  await page.locator('.welcome').waitFor();
  await page.waitForFunction(() => document.querySelector('.island')!.getBoundingClientRect().height >= 590);
  await shot('welcome');
  await page.setViewportSize({ width: 320, height: 580 });
  await page.waitForFunction(() => {
    const mascot = document.querySelector('.mascot-slot:not(.goo-slot) .mascot')!.getBoundingClientRect();
    const panel = document.querySelector('.panel')!.getBoundingClientRect();
    return mascot.left >= panel.left && mascot.right <= panel.left + 75;
  }, undefined, { timeout: 2000 });
  await page.setViewportSize({ width: 640, height: 660 });
  await button('Try a sample note').click();
  await button('Find my task').click();
  await button('Complete the tour').click();
  await tab('Settings').click();
  const xp = service.engine.snapshot().state.progress.xp;
  assert.ok(xp > 0);
  await button('Replay tour').click();
  await button('Skip tour').click();
  await tab('Tasks').click();
  assert.equal(service.engine.snapshot().state.progress.xp, xp);
  assert.equal(service.engine.snapshot().state.welcome.name, 'Pip');
  await service.engine.flush();
  console.log('ok  onboarding, one reward and replay');

  FileStorage.prototype.save = async () => { throw new Error('simulated write failure'); };
  await page.getByLabel('Add a task').fill('Verify changes');
  await button('Add task').click();
  await button('Retry save').waitFor();
  await shot('retry');
  FileStorage.prototype.save = save;
  await button('Retry save').click();
  await page.getByText(/Changes aren’t saved/).waitFor({ state: 'hidden' });
  assert.equal(service.engine.snapshot().runtime.saveFailed, false);
  console.log('ok  visible save failure and manual retry');

  await button('Edit “Verify changes”').click();
  const form = page.getByRole('form', { name: 'Edit task' });
  await form.getByLabel('Task title').fill('Test the beta');
  await form.getByLabel('Details').fill('Try on Windows');
  await form.getByLabel('Priority').selectOption('high');
  await form.getByLabel('Effort').selectOption('L');
  await form.getByLabel('Due date').fill('2030-05-09');
  await shot('editor');
  await button('Save changes').click();
  await button('Remove “Test the beta”').click();
  await page.locator('summary').filter({ hasText: 'Dismissed' }).click();
  await button('Restore “Test the beta”').click();
  await button('Edit “Test the beta”').waitFor();
  assert.equal(service.engine.snapshot().state.progress.xp, xp);
  await tab('Notes').click();
  await page.locator('#panel-notes input[type=file]').setInputFiles({
    name: 'Standup.md', mimeType: 'text/markdown', buffer: Buffer.from('- [ ] Check the dashboard'),
  });
  await button('Extract tasks').click();
  const review = page.getByRole('form', { name: 'Review tasks' });
  await review.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await page.getByLabel('Note text').inputValue(), '- [ ] Check the dashboard');
  assert.equal(service.engine.snapshot().state.notes.length, 0);
  await button('Remove file').click();
  await page.getByLabel('Note text').fill('- [ ] Review pull request\n- [ ] Send the summary');
  await button('Extract tasks').click();
  await review.getByText('Review pull request', { exact: true }).waitFor();
  await review.getByLabel('Task 1 title').fill('Review release notes');
  await review.getByLabel('Include task 2').uncheck();
  await shot('review');
  assert.equal(service.engine.snapshot().state.notes.length, 0);
  await review.locator('button[type=submit]').click();
  await review.waitFor({ state: 'hidden' });
  assert.equal(service.engine.snapshot().state.tasks.length, 3);
  await service.engine.flush();
  await page.reload();
  await page.locator('.pill').click();
  await button('Edit “Review release notes”').waitFor();
  assert.deepEqual(problems, []);
  console.log('ok  editing, restore, file review cancellation, selective import and reload');
} finally {
  FileStorage.prototype.save = save;
  await browser.close();
  await service.stop();
}
const restarted = await createService(options);
try {
  const state = restarted.engine.snapshot().state;
  assert.equal(state.welcome.status, 'completed');
  assert.equal(state.tasks.length, 3);
  const task = state.tasks.find((t) => t.title === 'Test the beta');
  assert.ok(task && task.status === 'open' && task.priority === 'high' && task.effort === 'L');
  assert.equal(task.details, 'Try on Windows');
  assert.equal(task.due, '2030-05-09');
  console.log('ok  saved data survived a service restart');
} finally {
  await restarted.stop();
  await rm(dataDir, { recursive: true, force: true });
}
