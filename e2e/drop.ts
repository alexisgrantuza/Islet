// Drags a file onto the island the way a browser reports it, and checks the whole sequence: the card opens and the mascot
// follows the cursor, the file is swallowed, the bar fills while the note is really read, and the tasks arrive.
// Also records the sequence as video and cuts contact sheets from it (e2e/out/drop-*.png).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createService } from '../packages/server/src/index';
import { launch } from './lib.mjs';

const NOTE = `Product sync

- Dana to send the signed contract to Acme by Friday 3pm
- Review the pricing page copy before the end of the week
- [ ] Book the venue for the offsite
- [x] Share last month's metrics
`;
const replyTasks = [
  { title: 'Send the signed contract to Acme', details: 'Owner: Dana', due: '2026-10-09T15:00', effort: 'S', priority: 'high', links: [], duplicate_of: null },
  { title: 'Review the pricing page copy', details: null, due: '2026-10-09', effort: 'M', priority: 'normal', links: [], duplicate_of: null },
  { title: 'Book the venue for the offsite', details: null, due: null, effort: 'S', priority: 'low', links: [], duplicate_of: null },
];
const slowModel = (async (_url: string, init: RequestInit) => {
  await new Promise((r) => setTimeout(r, 1800));
  const wantsTasks = JSON.stringify(JSON.parse(String(init.body)).messages).includes('<note');
  const content = wantsTasks ? JSON.stringify({ summary: 'Found 3 tasks.', tasks: replyTasks }) : 'OK';
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}) as unknown as typeof fetch;

const out = resolve('e2e/out');
await mkdir(out, { recursive: true });
const dataDir = await mkdtemp(join(tmpdir(), 'islet-drop-'));
const service = await createService({ dataDir, port: 0, autoPoll: false, env: {}, fetch: slowModel, uiDir: resolve('packages/ui/dist') });
const call = (method: string, path: string, body?: unknown) =>
  fetch(`${service.url}${path}`, { method, headers: { 'x-islet-token': service.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
await call('PUT', '/api/config', { provider: 'openai-compatible', llmBaseUrl: 'http://localhost:11434/v1', llmModel: 'llama3.1:8b' });
await call('PUT', '/api/settings', { idle: 'stay', sound: false });

const vdir = join(out, 'video-drop');
await rm(vdir, { recursive: true, force: true });
const browser = await launch();
const problems: string[] = [];
const created = Date.now();
const record = process.env.ISLET_SKIP_VIDEO !== '1';
const context = await browser.newContext({
  viewport: { width: 1280, height: 420 }, deviceScaleFactor: 2,
  ...(record ? { recordVideo: { dir: vdir, size: { width: 1280, height: 420 } } } : {}),
});
try {
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`pageerror: ${e}`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`${m.type()}: ${m.text()}`));
  await page.goto(service.url);
  await page.waitForSelector('.pill');
  await page.evaluate(() => {
    const w = window as any;
    w.__log = [];
    const cluster = document.querySelector('.cluster') as HTMLElement;
    new MutationObserver(() => w.__log.push([Date.now(), cluster.dataset.drop ?? '', cluster.dataset.mode])).observe(cluster, {
      attributes: true,
      attributeFilter: ['data-drop', 'data-mode'],
    });
  });
  await page.mouse.move(10, 400);
  await page.waitForTimeout(1200);

  /** Fires one drag event carrying a real File, aimed at whatever is under the point. */
  const drag = (type: string, x: number, y: number, file: { name: string; text: string; mime: string } = { name: 'Product sync.md', text: NOTE, mime: 'text/markdown' }) =>
    page.evaluate(
      ([type, x, y, f]) => {
        const dt = new DataTransfer();
        dt.items.add(new File([f.text], f.name, { type: f.mime }));
        const target = document.elementFromPoint(x, y) ?? document.body;
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
      },
      [type, x, y, file] as const,
    );
  const phase = () => page.locator('.cluster').getAttribute('data-drop');
  const varOf = (name: string) => page.locator('.cluster').evaluate((el, n) => el.style.getPropertyValue(n), name);

  const shot = (name: string) => page.screenshot({ path: join(out, `drop-${name}.png`), clip: { x: 440, y: 0, width: 400, height: 150 } });

  // 1. A file is carried toward the island and the mascot follows.
  await drag('dragenter', 150, 330);
  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-drop') === 'over', null, { timeout: 3000 });
  await page.waitForTimeout(500);
  const farGape = Number(await varOf('--gape'));
  for (const [x, y] of [[300, 260], [480, 180], [600, 110], [700, 70], [760, 60]] as const) {
    await drag('dragover', x, y);
    await page.waitForTimeout(160);
  }
  const nearX = await varOf('--drop-x');
  const nearGape = Number(await varOf('--gape'));
  assert.ok(parseFloat(nearX) > 40, `the mascot slid toward the cursor (${nearX})`);
  assert.ok(nearGape > farGape, `the mouth opened as the file came closer (${farGape} -> ${nearGape})`);
  assert.equal(await page.locator('.cluster').getAttribute('data-near'), '');
  console.log(`ok  the card opens, the mascot follows the cursor (x ${nearX}) and opens wider as it nears (${farGape.toFixed(2)} -> ${nearGape.toFixed(2)})`);
  await page.waitForTimeout(450);
  await shot('over');

  // 2. Drop. The file flies in, is chewed, and the bar fills while the note is really read.
  const dropAt = Date.now() - created;
  await drag('drop', 760, 60);
  await page.waitForFunction(() => !!document.querySelector('.drop-chip'), null, { timeout: 1500 });
  console.log('ok  the file takes flight as a chip');
  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-drop') === 'reading', null, { timeout: 4000 });
  assert.match((await page.locator('.drop-name').textContent()) ?? '', /Reading Product sync\.md/);
  // Another drag passing by while the file is being read is ignored, and does not upset the next one.
  await drag('dragenter', 640, 40);
  assert.equal(await phase(), 'reading');
  await page.waitForFunction(() => parseInt(document.querySelector('.drop-pct')?.textContent ?? '0', 10) >= 45, null, { timeout: 8000 });
  await shot('reading');
  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-drop') === 'done', null, { timeout: 12_000 });
  assert.match((await page.locator('.drop-result strong').textContent()) ?? '', /3 tasks found/);
  await page.waitForTimeout(550);
  await shot('done');
  console.log('ok  swallowed, read, and "3 tasks found"');
  await page.waitForFunction(() => !document.querySelector('.cluster')?.hasAttribute('data-drop'), null, { timeout: 5000 });

  const log = (await page.evaluate(() => (window as any).__log)) as Array<[number, string, string]>;
  const order = log.map((l) => l[1]).filter((p, i, all) => p && p !== all[i - 1]);
  assert.deepEqual(order, ['over', 'swallow', 'chew', 'reading', 'done'], `phases in order: ${order.join(' > ')}`);
  console.log(`ok  phases ran in order: ${order.join(' > ')}`);

  assert.equal(service.engine.snapshot().state.notes.length, 0, 'the drop waits for review');
  await page.locator('.note-review button[type=submit]').click();
  await page.locator('.note-review').waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  const state = (await (await call('GET', '/api/state')).json()) as any;
  const titles = state.snapshot.state.tasks.map((t: any) => t.title);
  assert.ok(titles.includes('Send the signed contract to Acme') && titles.length === 3, `the three tasks were created (${titles.join(', ')})`);
  assert.equal(state.snapshot.state.notes[0].title, 'Product sync');
  console.log('ok  the note was read by the model and the tasks exist');

  // 3. Changing your mind: leaving without dropping closes the card.
  await page.waitForTimeout(1500);
  await drag('dragenter', 640, 40);
  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-drop') === 'over', null, { timeout: 3000 });
  // Real coordinates, so it is the count of enters and leaves that closes the card, not the position.
  await drag('dragleave', 300, 200);
  await page.waitForFunction(() => !document.querySelector('.cluster')?.hasAttribute('data-drop'), null, { timeout: 3000 });
  console.log('ok  leaving without dropping closes the card');

  // 3b. A drag that goes quiet without a dragleave (the page was never told it ended) does not leave the card stuck open.
  await page.waitForTimeout(1200);
  await drag('dragenter', 640, 40);
  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-drop') === 'over', null, { timeout: 3000 });
  await page.waitForFunction(() => !document.querySelector('.cluster')?.hasAttribute('data-drop'), null, { timeout: 5000 });
  console.log('ok  a drag that silently ends closes the card by itself');

  // 4. A file it cannot read is refused with a reason.
  const image = { name: 'photo.png', text: 'not really a png', mime: 'image/png' };
  await page.waitForTimeout(1200);
  await drag('dragenter', 640, 40, image);
  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-drop') === 'over', null, { timeout: 3000 });
  assert.equal(await page.locator('.cluster').getAttribute('data-refuse'), 'true');
  assert.match((await page.locator('.drop-over strong').textContent()) ?? '', /Text files only/);
  await page.waitForTimeout(600);
  await shot('cannot-read');
  await page.waitForTimeout(500);
  await drag('drop', 640, 40, image);
  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-drop') === 'error', null, { timeout: 3000 });
  assert.match((await page.locator('.drop-error small').textContent()) ?? '', /only read text files/);
  await page.waitForTimeout(500);
  await shot('refused');
  await page.waitForFunction(() => !document.querySelector('.cluster')?.hasAttribute('data-drop'), null, { timeout: 6000 });
  assert.equal(((await (await call('GET', '/api/state')).json()) as any).snapshot.state.notes.length, 1, 'nothing was added for the refused file');
  console.log('ok  an image is refused with a reason and nothing is added');

  await page.waitForTimeout(800);
  const keep = { dropAt };
  void keep;
} finally {
  await context.close();
  await browser.close();
  await service.stop();
}

// Contact sheets from the video, around the successful drop.
try {
  const file = record && (await readdir(vdir)).find((f) => f.endsWith('.webm'));
  if (file) {
    const frames = join(vdir, 'frames');
    await mkdir(frames, { recursive: true });
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(vdir, file), '-vf', 'fps=12,crop=560:150:360:0,scale=iw*2:ih*2', `${frames}/f%03d.png`]);
    const all = (await readdir(frames)).sort();
    console.log(`video: ${all.length} frames at 12 fps`);
  }
} catch (error) {
  console.log('could not cut frames:', String(error).slice(0, 120));
}
try {
  const parts = ['over', 'reading', 'done'].map((n) => join(out, `drop-${n}.png`));
  const target = process.env.DOCS ? resolve('docs/drop-sequence.png') : join(out, 'drop-sequence.png');
  execFileSync('montage', [...parts, '-tile', '1x', '-geometry', '+0+8', '-background', '#0a0b0d', target]);
  console.log(`wrote ${target}`);
} catch (error) {
  console.log('could not compose the sequence image:', String(error).slice(0, 120));
}
console.log(problems.length ? `problems:\n${problems.join('\n')}` : 'no console problems');
