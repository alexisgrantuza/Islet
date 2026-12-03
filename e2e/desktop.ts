import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electronPath from 'electron';
import { _electron as electron } from 'playwright';

const userData = await mkdtemp(join(tmpdir(), 'islet-electron-'));
const app = await electron.launch({
  executablePath: electronPath as unknown as string,
  args: ['packages/desktop', '--no-sandbox', '--disable-gpu', `--user-data-dir=${userData}`],
  timeout: 60_000,
});
const problems: string[] = [];
const main = <T>(fn: (electron: typeof import('electron')) => T) => app.evaluate(fn as never) as Promise<T>;

try {
  const page = await app.firstWindow();
  page.on('pageerror', (e) => problems.push(`pageerror: ${e}`));
  // The lockdown probe below intentionally triggers CSP violations on example.com; those are the block working.
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('example.com') && problems.push(`console: ${m.text()}`));
  await page.waitForSelector('.island', { timeout: 30_000 });
  await page.waitForTimeout(800);

  // --- the window itself
  const win = await main(({ BrowserWindow, screen }) => {
    const w = BrowserWindow.getAllWindows()[0]!;
    return { count: BrowserWindow.getAllWindows().length, onTop: w.isAlwaysOnTop(), focusable: w.isFocusable(), visible: w.isVisible(), bounds: w.getBounds(), display: screen.getPrimaryDisplay().bounds, resizable: w.isResizable() };
  });
  assert.equal(win.count, 1);
  assert.equal(win.onTop, true, 'always on top');
  assert.equal(win.focusable, false, 'does not take focus until the panel opens');
  assert.equal(win.visible, true);
  assert.equal(win.resizable, false);
  assert.equal(win.bounds.y, win.display.y, 'sits at the very top of the screen');
  assert.equal(win.bounds.x, Math.round(win.display.x + (win.display.width - 640) / 2), 'centred horizontally');
  console.log(`ok  window: ${win.bounds.width}x${win.bounds.height} at (${win.bounds.x}, ${win.bounds.y}), always on top, not focusable`);

  // --- the bridge and the page
  const bridge = await page.evaluate(() => {
    const b = (window as any).islet;
    return { keys: Object.keys(b).sort(), platform: b.platform, hasToken: b.token.length > 10, api: b.apiBase, node: typeof (window as any).require, process: typeof (window as any).process };
  });
  assert.deepEqual(bridge.keys, ['apiBase', 'notify', 'onTogglePanel', 'platform', 'quit', 'setFocusable', 'setInteractive', 'setRegions', 'token']);
  assert.equal(bridge.hasToken, true);
  assert.match(bridge.api, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(bridge.node, 'undefined', 'the page has no Node access');
  assert.equal(bridge.process, 'undefined');
  assert.equal(await page.locator('.demo').count(), 0, 'no demo controls in the desktop app');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.platform), 'win');
  console.log('ok  preload bridge exposes only the intended verbs; page is isolated from Node');

  // --- click-through while idle, interactive while hovered, focusable while the panel is open
  await main(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0] as any;
    w.__ignoreCalls = [];
    const original = w.setIgnoreMouseEvents.bind(w);
    w.setIgnoreMouseEvents = (...args: unknown[]) => (w.__ignoreCalls.push(args[0]), original(...args));
  });
  const box = (await page.locator('.island').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(300);
  await page.mouse.move(5, 600);
  await page.waitForTimeout(300);
  const calls = await main(({ BrowserWindow }) => (BrowserWindow.getAllWindows()[0] as any).__ignoreCalls as boolean[]);
  assert.ok(calls.includes(false), 'hovering the island makes the window interactive');
  assert.equal(calls.at(-1), true, 'leaving the island makes the window click-through again');
  console.log('ok  click-through toggles with the pointer:', JSON.stringify(calls));

  // A file dragged in from another app sends the page no pointer events, so the main process watches the cursor itself and
  // opens the window to the mouse when it comes near the island. Here the cursor is faked, and the page is told nothing.
  await main(({ BrowserWindow, screen }) => {
    const w = BrowserWindow.getAllWindows()[0] as any;
    w.__ignoreCalls = [];
    const b = w.getBounds();
    (globalThis as any).__fakeCursor = { x: b.x + b.width / 2, y: 20 };
    (screen as any).getCursorScreenPoint = () => (globalThis as any).__fakeCursor;
  });
  await page.waitForTimeout(300);
  const near = await main(({ BrowserWindow }) => (BrowserWindow.getAllWindows()[0] as any).__ignoreCalls as boolean[]);
  assert.deepEqual(near, [false], 'the cursor nearing the island opens the window to the mouse, with no event from the page');
  await main(({ BrowserWindow }) => {
    const b = BrowserWindow.getAllWindows()[0]!.getBounds();
    (globalThis as any).__fakeCursor = { x: b.x - 400, y: 700 };
  });
  await page.waitForTimeout(300);
  const away = await main(({ BrowserWindow }) => (BrowserWindow.getAllWindows()[0] as any).__ignoreCalls as boolean[]);
  assert.deepEqual(away, [false, true], 'and it lets clicks through again once the cursor leaves');
  console.log('ok  the main process opens the window to the mouse near the island on its own:', JSON.stringify(away));

  await page.locator('.pill').click();
  await page.waitForSelector('.cluster[data-mode="panel"]');
  assert.equal(await main(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isFocusable()), true, 'focusable while the panel is open');
  await page.locator('[aria-label="Close"]').click();
  await page.waitForSelector('.cluster[data-mode="collapsed"]');
  await page.mouse.move(5, 600);
  await page.waitForTimeout(400);

  // a notification appearing on its own must not turn the whole window into a click-catcher
  await main(({ BrowserWindow }) => ((BrowserWindow.getAllWindows()[0] as any).__ignoreCalls.length = 0));
  await page.evaluate(async () => {
    const meta = (document.querySelector('meta[name="islet-token"]') as HTMLMetaElement).content;
    await fetch('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json', 'x-islet-token': meta }, body: JSON.stringify({ title: 'Deadline soon', due: new Date(Date.now() + 20 * 60000).toISOString().slice(0, 16), effort: 'S' }) });
  });
  await main(({ BrowserWindow }) => void 0);
  await page.waitForTimeout(300);
  const quiet = await main(({ BrowserWindow }) => (BrowserWindow.getAllWindows()[0] as any).__ignoreCalls as boolean[]);
  assert.ok(!quiet.includes(false), 'adding a task alone does not make the window interactive');
  console.log('ok  window stays click-through while a notification plays on its own');
  await page.locator('.pill').click();
  await page.waitForSelector('.cluster[data-mode="panel"]');

  // --- use the app
  await page.getByRole('button', { name: 'Skip tour' }).click();
  await page.getByLabel('Add a task').fill('Call Dana tomorrow at 3pm');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.task:has-text("Call Dana")');
  await page.locator('.task:has-text("Call Dana") .check').click();
  await page.waitForSelector('.done-list');
  await page.waitForFunction(() => !/ 0 \/ /.test(document.querySelector('.xp-meta')?.textContent ?? ' 0 / '));
  console.log('ok  added and completed a task inside Electron; XP awarded');

  // --- keyboard shortcut path: main process asks the page to toggle the panel
  await main(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.send('islet:toggle-panel'));
  await page.waitForSelector('.cluster[data-mode="collapsed"]');
  await page.waitForTimeout(400);
  assert.equal(await main(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isFocusable()), false, 'not focusable once the panel closes');
  await main(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.send('islet:toggle-panel'));
  await page.waitForSelector('.cluster[data-mode="panel"]');
  console.log('ok  toggle-panel message (what the global shortcut sends) opens and closes the panel');
  const shortcut = await main(({ globalShortcut }) => globalShortcut.isRegistered('CommandOrControl+Shift+Space'));
  console.log(`    global shortcut registered: ${shortcut}`);
  await page.waitForTimeout(1300);
  await page.screenshot({ path: 'e2e/out/desktop-panel.png', clip: { x: 0, y: 0, width: 640, height: 660 } });

  // --- dropping a file on the island, with the panel open: the card takes over, the file is read, and the panel comes back
  await page.evaluate(() => {
    for (const [type, x, y, delay] of [['dragenter', 320, 200, 0], ['dragover', 330, 60, 60], ['drop', 330, 60, 500]] as const) {
      setTimeout(() => {
        const dt = new DataTransfer();
        dt.items.add(new File(['- [ ] Wire up the drop test\n- Sam to send the deck by Friday'], 'Drop test.md', { type: 'text/markdown' }));
        (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
      }, delay);
    }
  });
  await page.waitForSelector('.cluster[data-mode="drop"]', { timeout: 5000 });
  await page.waitForSelector('.cluster[data-drop="reading"]', { timeout: 8000 });
  await page.waitForSelector('.cluster[data-drop="done"]', { timeout: 12_000 });
  assert.match((await page.locator('.drop-result strong').textContent()) ?? '', /2 tasks found/);
  await page.waitForSelector('.cluster[data-mode="panel"]', { timeout: 6000 });
  await page.locator('.note-review button[type=submit]').click();
  await page.getByRole('tab', { name: /Tasks/ }).click();
  await page.waitForSelector('.task:has-text("Wire up the drop test")', { timeout: 4000 });
  console.log('ok  a dropped file is swallowed, read, and its tasks land in the open panel');

  // --- a model that takes its time: the islets come out inside the window, take no clicks, and go home when it is done
  const slow = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const wantsTasks = Buffer.concat(chunks).toString().includes('<note');
      setTimeout(
        () => {
          const tasks = [
            { title: 'Call the vendor about the venue', details: null, due: null, effort: 'S', priority: 'normal', links: [], duplicate_of: null },
            { title: 'Send the icons to Priya', details: null, due: null, effort: 'S', priority: 'high', links: [], duplicate_of: null },
          ];
          const content = wantsTasks ? JSON.stringify({ summary: 'Two tasks.', tasks }) : 'OK';
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }] }));
        },
        wantsTasks ? 5500 : 20,
      );
    });
  });
  await new Promise<void>((resolve) => slow.listen(0, '127.0.0.1', resolve));
  try {
    const slowUrl = `http://127.0.0.1:${(slow.address() as AddressInfo).port}/v1`;
    await page.evaluate(async (url) => {
      const meta = (document.querySelector('meta[name="islet-token"]') as HTMLMetaElement).content;
      await fetch('/api/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-islet-token': meta },
        body: JSON.stringify({ provider: 'openai-compatible', llmBaseUrl: url, llmModel: 'kimi-k2.6' }),
      });
    }, slowUrl);
    await page.evaluate(() => {
      for (const [type, x, y, delay] of [['dragenter', 320, 200, 0], ['dragover', 330, 60, 60], ['drop', 330, 60, 500]] as const) {
        setTimeout(() => {
          const dt = new DataTransfer();
          dt.items.add(new File(['- [ ] Call the vendor about the venue\n- Priya to send the icons by Monday'], 'Venue.md', { type: 'text/markdown' }));
          (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
        }, delay);
      }
    });
    await page.waitForSelector('.cluster[data-drop="reading"]', { timeout: 8000 });
    await page.waitForSelector('.islets[data-state="play"]', { state: 'attached', timeout: 6000 });
    await page.waitForTimeout(2600);
    const out = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('.islet'))
        .filter((el) => el.hasAttribute('data-on'))
        .map((el) => {
          const r = (el.querySelector('.islet-body') as HTMLElement).getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, events: getComputedStyle(el).pointerEvents };
        }),
    );
    assert.equal(out.length, 3, 'all three islets are out');
    for (const s of out) {
      assert.ok(s.x > 0 && s.x < 640 && s.y > 0 && s.y < 660, `inside the 640x660 window (${s.x.toFixed(0)}, ${s.y.toFixed(0)})`);
      assert.equal(s.events, 'none');
    }
    await page.screenshot({ path: 'e2e/out/desktop-islets.png', clip: { x: 0, y: 0, width: 640, height: 260 } });
    await page.waitForSelector('.cluster[data-drop="done"]', { timeout: 12_000 });
    await page.waitForSelector('.islets[data-state="off"]', { state: 'attached', timeout: 4000 });
    assert.match((await page.locator('.drop-result strong').textContent()) ?? '', /2 tasks found/);
    await page.locator('.note-review button[type=submit]').click();
    await page.getByRole('tab', { name: /Tasks/ }).click();
    await page.waitForSelector('.task:has-text("Send the icons to Priya")', { timeout: 6000 });
    console.log('ok  with a slow model the islets play inside the window, take no clicks, and go home when the tasks arrive');
  } finally {
    await new Promise<void>((resolve) => slow.close(() => resolve()));
  }

  // --- the window cannot be steered anywhere else
  const popup = await page.evaluate(() => window.open('https://example.com', '_blank'));
  assert.equal(popup, null, 'new windows are denied');
  await page.evaluate(() => {
    location.href = 'https://example.com/';
  });
  await page.waitForTimeout(600);
  assert.match(page.url(), /^http:\/\/127\.0\.0\.1:\d+\//, 'navigation away is blocked');
  const outbound = await page.evaluate(() => fetch('https://example.com/').then(() => 'allowed', () => 'blocked'));
  assert.equal(outbound, 'blocked', 'the page cannot call out');
  const asks = await page.evaluate(() => navigator.permissions.query({ name: 'geolocation' as PermissionName }).then((p) => p.state));
  assert.notEqual(asks, 'granted');
  console.log('ok  popups, navigation, outbound requests and permissions are locked down');

  assert.deepEqual(problems, [], `renderer problems:\n${problems.join('\n')}`);
  console.log('desktop end-to-end flow passed');
} finally {
  await app.close();
  await rm(userData, { recursive: true, force: true });
}
