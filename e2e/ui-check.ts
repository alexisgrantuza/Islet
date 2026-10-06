// Drives the real service with a fake OpenAI-compatible model and captures the new screens:
// the centred pill, sample notes, the any-model connection form, sound and idle settings, and the idle states.
import { mkdtemp, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createService } from '../packages/server/src/index';
import { launch } from './lib.mjs';

const tasks = [
  { title: 'Send the signed contract to Acme', details: 'Owner: Dana', due: '2026-10-09T15:00', effort: 'S', priority: 'high', links: [], duplicate_of: null },
  { title: 'Review the pricing page copy', details: null, due: '2026-10-09', effort: 'M', priority: 'normal', links: [], duplicate_of: null },
  { title: 'Fix the login redirect bug', details: 'Owner: Leo', due: null, effort: 'M', priority: 'normal', links: ['https://github.com/acme/web/pull/142'], duplicate_of: null },
  { title: 'Book the venue for the offsite', details: null, due: null, effort: 'S', priority: 'low', links: [], duplicate_of: null },
];
const fakeModel = (async (_url: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body));
  const wantsTasks = JSON.stringify(body.messages).includes('<note');
  await new Promise((r) => setTimeout(r, 900));
  const content = wantsTasks ? JSON.stringify({ summary: 'Found 4 tasks. The Acme contract is the urgent one.', tasks }) : 'OK';
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}) as unknown as typeof fetch;

await mkdir('e2e/out', { recursive: true });
const dataDir = await mkdtemp(join(tmpdir(), 'islet-ui-'));
const service = await createService({ dataDir, port: 0, autoPoll: false, env: {}, fetch: fakeModel, uiDir: resolve('packages/ui/dist') });
const put = (path: string, body: unknown) =>
  fetch(`${service.url}${path}`, { method: 'PUT', headers: { 'x-islet-token': service.token, 'content-type': 'application/json' }, body: JSON.stringify(body) });

const browser = await launch();
const problems: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 4 });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e}`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`${m.type()}: ${m.text()}`));
  await put('/api/config', { provider: 'openai-compatible', llmBaseUrl: 'http://localhost:11434/v1', llmModel: 'llama3.1:8b' });
  await put('/api/settings', { idle: 'stay' });

  await page.goto(service.url);
  await page.waitForSelector('.pill');
  await page.mouse.move(10, 700);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'e2e/out/ui-pill.png', clip: { x: 540, y: 0, width: 200, height: 48 } });

  await page.locator('.pill').click();
  await page.getByRole('tab', { name: /Notes/ }).click();
  await page.getByRole('button', { name: 'Meeting notes' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'e2e/out/ui-notes.png', clip: { x: 400, y: 0, width: 480, height: 640 } });
  await page.getByRole('button', { name: 'Extract tasks' }).click();
  await page.waitForSelector('.cluster[data-mode="notify"], .cluster[data-mode="panel"]');
  await page.waitForTimeout(2800);
  await page.screenshot({ path: 'e2e/out/ui-notes-done.png', clip: { x: 400, y: 0, width: 480, height: 640 } });

  await page.getByRole('tab', { name: /Settings/ }).click();
  await page.getByRole('button', { name: 'Test connection' }).click();
  await page.waitForSelector('.test-result');
  await page.waitForTimeout(300);
  await page.locator('.connection').first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'e2e/out/ui-settings-ai.png', clip: { x: 400, y: 0, width: 480, height: 640 } });
  console.log('test result:', await page.locator('.test-result').textContent());
  await page.locator('.tab-body').evaluate((el) => (el.scrollTop = 400));
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'e2e/out/ui-settings-sound.png', clip: { x: 400, y: 0, width: 480, height: 640 } });

} finally {
  await browser.close();
  await service.stop();
}
console.log(problems.length ? `problems:\n${problems.join('\n')}` : 'no console problems');
