// Drops a real note onto the island while a slow model reads it, and checks what the islets do: they come out after a
// moment, circle the island in front of and behind it, talk, never take a click, cheer when the reading is done, and
// go back in. Also checks the cases where they must stay away: a quick read, the setting off, professional mode.
// Writes a contact sheet of the sequence to e2e/out/islets-sheet-*.png (and docs/islets.png with DOCS=1).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createService } from '../packages/server/src/index';
import { launch } from './lib.mjs';

const THINK_MS = Number(process.env.THINK_MS ?? 14_000);
const NOTE = await readFile(resolve('samples/product-sync.md'), 'utf8');
const tasks = [
  ['Send the signed contract to Acme', 'high', '2026-10-09T15:00'],
  ['Review the pricing page copy', 'normal', '2026-10-09'],
  ['Fix the login redirect bug', 'normal', '2026-10-28'],
  ['Book the venue for the offsite', 'low', null],
  ['Prepare the kickoff deck', 'normal', '2026-10-12T09:00'],
  ['Share the final icons in #design', 'normal', '2026-10-09'],
  ['Schedule the launch retro', 'normal', null],
  ['Send Sam the invoice for the October work', 'high', null],
  ['Update the status page template', 'normal', null],
  ['Look into switching CI providers', 'low', null],
].map(([title, priority, due]) => ({ title, details: null, due, effort: 'M', priority, links: [], duplicate_of: null }));

let thinkFor = THINK_MS;
const thinkingModel = (async (_url: string, init: RequestInit) => {
  const wantsTasks = JSON.stringify(JSON.parse(String(init.body)).messages).includes('<note');
  await new Promise((r) => setTimeout(r, wantsTasks ? thinkFor : 50));
  const content = wantsTasks ? JSON.stringify({ summary: 'Found 10 tasks.', tasks }) : 'OK';
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}) as unknown as typeof fetch;

const out = resolve('e2e/out');
const framesDir = join(out, 'islets-frames');
await mkdir(out, { recursive: true });
await rm(framesDir, { recursive: true, force: true });
await mkdir(framesDir, { recursive: true });
const dataDir = await mkdtemp(join(tmpdir(), 'islet-islets-'));
const service = await createService({ dataDir, port: 0, autoPoll: false, env: {}, fetch: thinkingModel, uiDir: resolve('packages/ui/dist') });
const call = (method: string, path: string, body?: unknown) =>
  fetch(`${service.url}${path}`, { method, headers: { 'x-islet-token': service.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
const useModel = () => call('PUT', '/api/config', { provider: 'openai-compatible', llmBaseUrl: 'http://localhost:11434/v1', llmModel: 'kimi-k2.6' });
const useOffline = () => call('PUT', '/api/config', { provider: 'anthropic' });
await useModel();
await call('PUT', '/api/settings', { idle: 'stay', sound: false });

const browser = await launch();
const problems: string[] = [];
const context = await browser.newContext({ viewport: { width: 1280, height: 420 }, deviceScaleFactor: 2 });
try {
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`pageerror: ${e}`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`${m.type()}: ${m.text()}`));
  await page.goto(service.url);
  await page.waitForSelector('.pill');
  await page.mouse.move(10, 400);
  await page.waitForTimeout(1000);

  const drag = (type: string, x: number, y: number) =>
    page.evaluate(
      ([type, x, y, text]) => {
        const dt = new DataTransfer();
        dt.items.add(new File([text], 'Product sync.md', { type: 'text/markdown' }));
        const target = document.elementFromPoint(x, y) ?? document.body;
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
      },
      [type, x, y, NOTE] as const,
    );
  const dropFile = async () => {
    await drag('dragenter', 400, 300);
    await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-drop') === 'over', null, { timeout: 3000 });
    for (const [x, y] of [[520, 200], [640, 90], [640, 60]] as const) {
      await drag('dragover', x, y);
      await page.waitForTimeout(120);
    }
    await drag('drop', 640, 60);
  };
  const islets = () => page.locator('.islets');
  const state = () => islets().getAttribute('data-state');
  const settled = async () => {
    await page.waitForFunction(() => !document.querySelector('.cluster')?.hasAttribute('data-drop'), null, { timeout: 40_000 });
    await page.locator('.note-review button[type=submit]').click();
    await page.locator('.note-review').waitFor({ state: 'hidden' });
    await page.keyboard.press('Escape');
  };
  /** The messages the earlier reads left behind take their turn on the island; dismiss them until the pill is free to click. */
  const quiet = async () => {
    for (let i = 0; i < 40; i++) {
      if ((await page.locator('.cluster').getAttribute('data-mode')) === 'collapsed') return;
      await page.keyboard.press('Escape');
      await page.waitForTimeout(520);
    }
    throw new Error('the island never went quiet');
  };
  const sample = () =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('.islet')).map((el) => {
        const r = (el.querySelector('.islet-body') as HTMLElement).getBoundingClientRect();
        return {
          on: el.hasAttribute('data-on'),
          front: el.hasAttribute('data-front'),
          say: el.hasAttribute('data-say') ? (el.dataset.kind ?? '') : '',
          glyph: el.dataset.glyph ?? '',
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
          w: r.width,
          h: r.height,
          events: getComputedStyle(el).pointerEvents,
          z: getComputedStyle(el).zIndex,
        };
      }),
    );

  // 1. A slow read: the islets come out, play, cheer and go home.
  const dropped = Date.now();
  await dropFile();
  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-drop') === 'reading', null, { timeout: 4000 });
  const readingFrom = Date.now();
  assert.equal(await state(), 'off', 'nothing is out yet, so a quick read would never show them');
  await page.waitForTimeout(700);
  assert.equal(await state(), 'off', 'still waiting, in case the read is over in a moment');
  await page.waitForFunction(() => document.querySelector('.islets')?.getAttribute('data-state') === 'in', null, { timeout: 3000 });
  const cameOutAfter = Date.now() - readingFrom;
  assert.ok(cameOutAfter > 900 && cameOutAfter < 2200, `they came out ${cameOutAfter} ms into the reading`);
  console.log(`ok  the islets came out ${cameOutAfter} ms into a slow read, not before`);

  const seen = { says: new Set<string>(), glyphs: new Set<string>(), fronts: [new Set<boolean>(), new Set<boolean>(), new Set<boolean>()], travelled: [0, 0, 0] };
  let previous: Array<{ x: number; y: number }> | null = null;
  let maxOnScreen = 0;
  let frame = 0;
  // What each frame shows, so the picture for the README can be made of frames where a bubble is fully open.
  const meta: Array<{ file: string; on: number; bubbles: Array<{ kind: string; glyph: string; age: number }>; behind: boolean; cheer?: boolean }> = [];
  const bubbleKey = ['', '', ''];
  const bubbleSince = [0, 0, 0];
  const states: string[] = [];
  const startedPlaying = Date.now();
  while (Date.now() - startedPlaying < THINK_MS - 3500 - cameOutAfter) {
    const now = await sample();
    const st = (await state()) ?? '';
    if (states[states.length - 1] !== st) states.push(st);
    now.forEach((s, i) => {
      if (s.on) seen.fronts[i]!.add(s.front);
      if (s.say) seen.says.add(s.say);
      if (s.glyph && s.say === 'glyph') seen.glyphs.add(s.glyph);
      if (previous && s.on) seen.travelled[i]! += Math.hypot(s.x - previous[i]!.x, s.y - previous[i]!.y);
      assert.equal(s.events, 'none', 'an islet never takes the mouse');
      assert.ok(s.x > 24 && s.x < 1256, `islet ${i} stays on screen (x ${s.x.toFixed(0)})`);
    });
    maxOnScreen = Math.max(maxOnScreen, now.filter((s) => s.on).length);
    previous = now.map((s) => ({ x: s.x, y: s.y }));
    const stamp = Date.now();
    now.forEach((s, i) => {
      const key = s.say ? `${s.say}:${s.glyph}` : '';
      if (key !== bubbleKey[i]) {
        bubbleKey[i] = key;
        bubbleSince[i] = stamp;
      }
    });
    const file = `f${String(frame++).padStart(3, '0')}.png`;
    meta.push({
      file,
      on: now.filter((s) => s.on).length,
      bubbles: now.flatMap((s, i) => (s.say ? [{ kind: s.say, glyph: s.glyph, age: stamp - bubbleSince[i]! }] : [])),
      behind: now.some((s) => s.on && !s.front && Math.abs(s.x - 640) < 160 && s.y > 112 && s.y < 150),
    });
    await page.screenshot({ path: join(framesDir, file), clip: { x: 340, y: 0, width: 600, height: 190 } });
  }
  assert.equal(maxOnScreen, 3, 'all three came out');
  assert.ok(seen.travelled.every((d) => d > 150), `each of them went somewhere (${seen.travelled.map((d) => d.toFixed(0)).join(', ')} px)`);
  assert.ok(seen.fronts.some((f) => f.size === 2), 'at least one went behind the island and came round in front of it again');
  assert.ok(seen.says.has('dots') && (seen.says.has('bars') || seen.says.has('glyph')), `they typed and then said something (${[...seen.says].join(', ')})`);
  console.log(`ok  they circled the island (${seen.travelled.map((d) => `${d.toFixed(0)}px`).join(', ')}), passed behind and in front, and spoke: ${[...seen.says].join(', ')}${seen.glyphs.size ? ` (${[...seen.glyphs].join(', ')})` : ''}`);

  // They are decoration: a click aimed at one reaches whatever is underneath.
  const probe = (await sample()).find((s) => s.on)!;
  const hit = await page.evaluate(([x, y]) => (document.elementFromPoint(x!, y!) as HTMLElement | null)?.className ?? '', [probe.x, probe.y] as const);
  assert.ok(!/islet/.test(String(hit)), `the pointer goes straight through them (${hit})`);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.islets')!).pointerEvents), 'none');
  console.log('ok  the pointer goes straight through them');

  // Reading ends: they cheer, then go home.
  await page.waitForFunction(() => document.querySelector('.cluster')?.getAttribute('data-drop') === 'done', null, { timeout: 30_000 });
  const doneAt = Date.now();
  await page.waitForFunction(() => document.querySelector('.islets')?.getAttribute('data-state') === 'cheer', null, { timeout: 1500 });
  console.log(`ok  they cheered as the result came in (${Date.now() - doneAt} ms after it)`);
  const cheering = await sample();
  assert.ok(cheering.filter((s) => s.on).length === 3, 'all three are still out while they cheer');
  await page.waitForTimeout(260);
  const cheerFile = `f${String(frame++).padStart(3, '0')}.png`;
  meta.push({ file: cheerFile, on: 3, bubbles: [], behind: false, cheer: true });
  await page.screenshot({ path: join(framesDir, cheerFile), clip: { x: 340, y: 0, width: 600, height: 190 } });
  await writeFile(join(framesDir, 'meta.json'), JSON.stringify(meta, null, 1));
  await page.waitForFunction(() => document.querySelector('.islets')?.getAttribute('data-state') === 'off', null, { timeout: 2500 });
  assert.ok(Date.now() - doneAt < 2300, 'they were gone before the card had long closed');
  assert.ok((await sample()).every((s) => !s.on), 'nobody is left on screen');
  await settled();
  assert.deepEqual(states.filter((s) => s !== 'off').slice(0, 2), ['in', 'play']);
  console.log(`ok  gone again ${Date.now() - doneAt} ms after the result; phases ${[...states, 'cheer', 'out', 'off'].join(' > ')}`);

  const state1 = (await (await call('GET', '/api/state')).json()) as any;
  assert.equal(state1.snapshot.state.tasks.length, 10);
  assert.equal(state1.snapshot.state.notes[0].agent, 'llm');
  console.log(`ok  the thinking model's ten tasks arrived (${((Date.now() - dropped) / 1000).toFixed(1)} s from the drop)`);

  // 2. A quick read: they never show.
  await page.waitForTimeout(1500);
  thinkFor = 350;
  const quick = [] as string[];
  await dropFile();
  const until = Date.now() + 4200;
  while (Date.now() < until) {
    quick.push((await state()) ?? '');
    await page.waitForTimeout(40);
  }
  assert.ok(quick.every((s) => s === 'off'), `a read that takes a moment never brings them out (${[...new Set(quick)].join(',')})`);
  await settled();
  console.log('ok  a quick read never brings them out');

  // 3. Switched off, professional mode, simple motion, offline: no islets.
  thinkFor = 5000;
  const never = async (why: string) => {
    await page.waitForTimeout(1600);
    const seenStates = new Set<string>();
    await dropFile();
    const end = Date.now() + 4800;
    while (Date.now() < end) {
      seenStates.add((await state()) ?? '');
      await page.waitForTimeout(60);
    }
    assert.deepEqual([...seenStates], ['off'], `no islets ${why}`);
    await settled();
    console.log(`ok  no islets ${why}`);
  };
  await call('PUT', '/api/settings', { islets: false });
  await never('when they are switched off');
  await call('PUT', '/api/settings', { islets: true, professionalMode: true });
  await never('in professional mode');
  await call('PUT', '/api/settings', { professionalMode: false, focusMode: true });
  await never('in focus mode');
  await call('PUT', '/api/settings', { focusMode: false, motion: 'simple' });
  await never('with simple motion');
  await call('PUT', '/api/settings', { motion: 'random' });
  await useOffline();
  await never('when the built-in parser reads it');
  await useModel();

  // 4. The setting really turns them back on.
  thinkFor = 6500;
  await page.waitForTimeout(1500);
  await dropFile();
  await page.waitForFunction(() => document.querySelector('.islets')?.getAttribute('data-state') === 'play', null, { timeout: 5000 });
  console.log('ok  switched back on, they play again');
  await settled();
  await page.waitForTimeout(800);
  assert.equal(await state(), 'off');

  // 5. A note read with no drag at all: the mascot waits beside the island, and the islets make room for it.
  thinkFor = 8000;
  await page.waitForTimeout(1500);
  const sideDir = join(framesDir, 'side');
  await mkdir(sideDir, { recursive: true });
  void call('POST', '/api/notes', { title: 'Standup', text: NOTE, source: 'paste' });
  await page.waitForFunction(() => document.querySelector('.islets')?.getAttribute('data-state') === 'play', null, { timeout: 6000 });
  assert.equal(await page.locator('.cluster').getAttribute('data-mode'), 'notify', 'the island is showing its busy message');
  let sideFrames = 0;
  let sideMax = 0;
  const sideUntil = Date.now() + 4600;
  while (Date.now() < sideUntil) {
    const now = await sample();
    const mascot = (await page.locator('.mascot-slot:not(.goo-slot) .mascot').first().boundingBox())!;
    sideMax = Math.max(sideMax, now.filter((s) => s.on).length);
    for (const s of now) {
      assert.ok(s.x > 24 && s.x < 1256, 'they stay inside the window beside a message');
      // Whoever is talking is never hidden under the mascot that waits at the left.
      if (s.say) assert.ok(s.x - s.w / 2 > mascot.x + mascot.width || s.x + s.w / 2 < mascot.x, `a speaker stays clear of the mascot (${s.x.toFixed(0)} vs ${mascot.x.toFixed(0)}..${(mascot.x + mascot.width).toFixed(0)})`);
    }
    await page.screenshot({ path: join(sideDir, `s${String(sideFrames++).padStart(3, '0')}.png`), clip: { x: 340, y: 0, width: 600, height: 190 } });
  }
  assert.equal(sideMax, 3);
  await page.waitForFunction(() => document.querySelector('.islets')?.getAttribute('data-state') === 'off', null, { timeout: 12_000 });
  console.log('ok  a note read without a drag brings them out beside the busy message too, and they go when it is done');
  await page.waitForTimeout(6500);

  // 5b. The panel open on the Notes tab: a pasted note is read the same way, and the islets play at the panel's foot.
  await page.setViewportSize({ width: 1280, height: 700 });
  thinkFor = 7000;
  await quiet();
  await page.waitForTimeout(600);
  await page.locator('.pill').click();
  await page.waitForSelector('.cluster[data-mode="panel"]');
  await page.getByRole('tab', { name: 'Notes' }).click();
  await page.getByLabel('Note text').fill('- [ ] Call the vendor about the venue\n- Priya to send the icons by Monday');
  await page.getByRole('button', { name: 'Extract tasks' }).click();
  await page.waitForFunction(() => document.querySelector('.islets')?.getAttribute('data-state') === 'play', null, { timeout: 6000 });
  const panelDir = join(framesDir, 'panel');
  await mkdir(panelDir, { recursive: true });
  let panelFrames = 0;
  let panelMax = 0;
  const panelUntil = Date.now() + 4200;
  while (Date.now() < panelUntil) {
    const now = await sample();
    panelMax = Math.max(panelMax, now.filter((s) => s.on).length);
    for (const s of now) if (s.on) assert.ok(s.y > 0 && s.y < 700 && s.x > 24 && s.x < 1256, `they stay inside the window at the panel's foot (${s.x.toFixed(0)}, ${s.y.toFixed(0)})`);
    await page.screenshot({ path: join(panelDir, `p${String(panelFrames++).padStart(3, '0')}.png`), clip: { x: 340, y: 470, width: 600, height: 230 } });
  }
  assert.equal(panelMax, 3);
  await page.waitForFunction(() => document.querySelector('.islets')?.getAttribute('data-state') === 'off', null, { timeout: 12_000 });
  console.log('ok  a note read from the Notes tab brings them out at the foot of the open panel too');
  await page.waitForTimeout(500);
  await page.locator('.note-review').getByRole('button', { name: 'Cancel' }).click();
  await page.locator('[aria-label="Close"]').click();
  await page.waitForSelector('.cluster[data-mode="collapsed"]');
  await page.setViewportSize({ width: 1280, height: 420 });

  // 6. A light desktop: they have to read against it as well.
  await page.evaluate(() => {
    (document.querySelector('.backdrop') as HTMLElement).style.background = 'linear-gradient(180deg, #e8ebf1, #cfd5e0)';
  });
  thinkFor = 9000;
  await page.waitForTimeout(1500);
  await dropFile();
  await page.waitForFunction(() => document.querySelector('.islets')?.getAttribute('data-state') === 'play', null, { timeout: 5000 });
  let lightFrame = 0;
  const lightUntil = Date.now() + 5200;
  while (Date.now() < lightUntil) {
    await page.screenshot({ path: join(framesDir, `light${String(lightFrame++).padStart(3, '0')}.png`), clip: { x: 340, y: 0, width: 600, height: 190 } });
  }
  await settled();
  console.log('ok  recorded them on a light desktop too');
} finally {
  await context.close();
  await browser.close();
  await service.stop();
}

// Contact sheets of what was recorded.
try {
  const all = (await readdir(framesDir)).filter((f) => /^f\d+\.png$/.test(f)).sort();
  const light = (await readdir(framesDir)).filter((f) => /^light\d+\.png$/.test(f)).sort();
  const pick = (files: string[], count: number) => Array.from({ length: Math.min(count, files.length) }, (_, i) => files[Math.round((i * (files.length - 1)) / Math.max(1, Math.min(count, files.length) - 1))]!);
  const sheet = (files: string[], name: string) => {
    const target = join(out, name);
    execFileSync('montage', [...files.map((f) => join(framesDir, f)), '-tile', '2x', '-geometry', '600x190+4+4', '-background', '#0a0b0d', target]);
    return target;
  };
  const chosen = pick(all, 24);
  const sheets = [0, 1, 2].map((k) => sheet(chosen.slice(k * 8, k * 8 + 8), `islets-sheet-dark-${k + 1}.png`));
  if (light.length) sheets.push(sheet(pick(light, 8), 'islets-sheet-light.png'));
  const panelShots = (await readdir(join(framesDir, 'panel'))).filter((f) => /^p\d+\.png$/.test(f)).sort();
  if (panelShots.length) {
    const chosenPanel = Array.from({ length: Math.min(6, panelShots.length) }, (_, i) => join(framesDir, 'panel', panelShots[Math.round((i * (panelShots.length - 1)) / Math.max(1, Math.min(6, panelShots.length) - 1))]!));
    const target = join(out, 'islets-sheet-panel.png');
    execFileSync('montage', [...chosenPanel, '-tile', '2x', '-geometry', '600x230+4+4', '-background', '#0a0b0d', target]);
    sheets.push(target);
  }
  const side = (await readdir(join(framesDir, 'side'))).filter((f) => /^s\d+\.png$/.test(f)).sort();
  if (side.length) {
    const chosenSide = Array.from({ length: Math.min(8, side.length) }, (_, i) => join(framesDir, 'side', side[Math.round((i * (side.length - 1)) / Math.max(1, Math.min(8, side.length) - 1))]!));
    const target = join(out, 'islets-sheet-notice.png');
    execFileSync('montage', [...chosenSide, '-tile', '2x', '-geometry', '600x190+4+4', '-background', '#0a0b0d', target]);
    sheets.push(target);
  }
  console.log(`wrote ${sheets.join(', ')} (${all.length} frames)`);
  if (process.env.DOCS) {
    const meta = JSON.parse(await readFile(join(framesDir, 'meta.json'), 'utf8')) as Array<{ file: string; on: number; bubbles: Array<{ kind: string; glyph: string; age: number }>; behind: boolean; cheer?: boolean }>;
    const open = (kind: string, glyph: string, age: number) => meta.find((m) => m.bubbles.some((b) => b.kind === kind && b.glyph === glyph && b.age >= age))?.file;
    const story = [
      meta[0]?.file,
      open('dots', '', 300),
      open('bars', '', 450),
      open('glyph', 'wow', 350),
      open('glyph', 'ok', 350),
      meta.find((m) => m.cheer)?.file,
    ].filter((f): f is string => Boolean(f));
    execFileSync('montage', [...story.map((f) => join(framesDir, f)), '-tile', '2x', '-geometry', '600x190+4+4', '-background', '#0a0b0d', resolve('docs/islets.png')]);
    console.log(`wrote docs/islets.png from ${story.join(', ')}`);
  }
} catch (error) {
  console.log('could not compose the contact sheets:', String(error).slice(0, 160));
}
console.log(problems.length ? `problems:\n${problems.join('\n')}` : 'no console problems');
