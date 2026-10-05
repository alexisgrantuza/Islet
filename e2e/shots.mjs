import { resolve } from 'node:path';
import { launch, serveStatic } from './lib.mjs';

const { server, port } = await serveStatic(resolve('packages/ui/dist'));
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.push(m.type() + ': ' + m.text()));

const top = { x: 340, y: 0, width: 600, height: 150 };
const shot = (name, clip) => page.screenshot({ path: `e2e/out/${name}.png`, ...(clip ? { clip } : {}) });
const island = page.locator('.cluster');
const mode = () => island.getAttribute('data-mode');

// Waits until the island has stayed collapsed, so queued notifications have all played out.
async function settled() {
  await page.mouse.move(20, 600); // hovering the island pauses notification timers
  for (let i = 0; i < 60; i++) {
    await page.waitForSelector('.cluster[data-mode="collapsed"]', { timeout: 25000 });
    await page.waitForTimeout(700);
    if ((await mode()) === 'collapsed') return;
  }
}
async function scenario(label, kind) {
  await settled();
  await page.getByRole('button', { name: new RegExp(label) }).click();
  await page.waitForSelector(`.cluster[data-mode="notify"] .notice.kind-${kind}`, { timeout: 6000 });
}

await page.goto(`http://127.0.0.1:${port}/?demo`);
await page.waitForSelector('.island');
await page.waitForTimeout(900);
await shot('01-collapsed', top);

await settled();
await page.getByRole('button', { name: /Upload meeting notes/ }).click();
await page.waitForTimeout(250);
await shot('02-thinking', top);
await page.waitForSelector('.cluster[data-mode="notify"] .notice.kind-tasks-extracted', { timeout: 6000 });
await page.waitForTimeout(1500);
await shot('03-extracted', { x: 340, y: 0, width: 600, height: 200 });

await scenario('PR merged \\(linked\\)', 'task-completed');
await page.waitForTimeout(900);
await shot('04-celebrate', { x: 240, y: 0, width: 800, height: 420 });

await scenario('PR merged \\(unsure\\)', 'completion-proposal');
await page.waitForTimeout(1500);
await shot('05-proposal', { x: 340, y: 0, width: 600, height: 200 });
await page.locator('.cluster[data-mode="notify"] .notice-actions .btn-primary').click();

await scenario('Deadline approaching', 'deadline');
await page.waitForTimeout(1500);
await shot('05b-deadline', { x: 340, y: 0, width: 600, height: 200 });

await scenario('Streak at risk', 'streak-risk');
await page.waitForTimeout(1500);
await shot('05c-streak', { x: 340, y: 0, width: 600, height: 200 });

await scenario('Level up', 'task-completed');
await page.waitForTimeout(1000);
await shot('05d-levelup', { x: 240, y: 0, width: 800, height: 420 });

await settled();
await page.getByRole('button', { name: /Open Islet/ }).click();
await page.waitForTimeout(1300);
const panel = { x: 300, y: 0, width: 680, height: 700 };
await shot('06-panel-tasks', panel);
for (const [tab, name] of [['Notes', '07-panel-notes'], ['Activity', '08-panel-activity'], ['Settings', '09-panel-settings']]) {
  await page.getByRole('tab', { name: new RegExp(tab) }).click();
  await page.waitForTimeout(350);
  await shot(name, panel);
}
await shot('10-full-page');
await browser.close();
server.close();
console.log(errors.length ? 'ISSUES:\n' + errors.join('\n') : 'no console errors or warnings');
