// Checks the idle behaviour end to end: doze after the delay, slide away a few seconds later, wake on hover and on a message.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createService } from '../packages/server/src/index';
import { launch } from './lib.mjs';

const dataDir = await mkdtemp(join(tmpdir(), 'islet-idle-'));
const service = await createService({ dataDir, port: 0, autoPoll: false, env: {}, uiDir: resolve('packages/ui/dist') });
const call = (method: string, path: string, body?: unknown) =>
  fetch(`${service.url}${path}`, { method, headers: { 'x-islet-token': service.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
await call('PUT', '/api/settings', { idle: 'hide', idleSeconds: 15, sound: false });

const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 3 });
  const idle = () => page.locator('.cluster').getAttribute('data-idle');
  const clip = { x: 450, y: 0, width: 380, height: 56 };
  await page.goto(service.url);
  await page.waitForSelector('.pill');
  await page.mouse.move(10, 700);
  assert.equal(await idle(), null);

  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-idle') === 'drowsy', null, { timeout: 20_000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: 'e2e/out/idle-drowsy.png', clip });
  console.log('ok  dozes into a small pill after the delay');

  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-idle') === 'away', null, { timeout: 12_000 });
  await page.waitForTimeout(1100);
  await page.screenshot({ path: 'e2e/out/idle-away.png', clip });
  const top = await page.locator('.island').evaluate((el) => el.getBoundingClientRect().bottom);
  assert.ok(top > 2 && top < 14, `a small tab stays visible (bottom edge at ${top}px)`);
  console.log('ok  slides away and leaves a tab to hover');

  await page.mouse.move(640, 5);
  await page.waitForFunction(() => !document.querySelector('.cluster')?.hasAttribute('data-idle'), null, { timeout: 3000 });
  await page.waitForTimeout(1100);
  await page.screenshot({ path: 'e2e/out/idle-awake.png', clip });
  console.log('ok  hovering the tab wakes it');

  // Go away again, then let a message wake it.
  await page.mouse.move(10, 700);
  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-idle') === 'away', null, { timeout: 30_000 });
  await call('POST', '/api/tasks', { title: 'Wake up call', due: new Date(Date.now() - 3600_000).toISOString().slice(0, 16), parse: false });
  await call('POST', '/api/notes', { title: 'Wake', text: '- [ ] Something to do' });
  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-mode') === 'notify', null, { timeout: 8000 });
  assert.equal(await idle(), null);
  console.log('ok  a message wakes it and the mascot comes out');
} finally {
  await browser.close();
  await service.stop();
}
