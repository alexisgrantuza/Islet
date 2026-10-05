// Regenerates the screenshots used in the README: node e2e/docs.mjs (after building the UI).
import { resolve } from 'node:path';
import { launch, serveStatic } from './lib.mjs';

const { server, port } = await serveStatic(resolve('packages/ui/dist'));
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2 });
const island = page.locator('.cluster');
const strip = { x: 340, y: 0, width: 600, height: 205 };
const out = (name, clip) => page.screenshot({ path: `docs/${name}.png`, clip });

async function settled() {
  await page.mouse.move(20, 600);
  for (let i = 0; i < 60; i++) {
    await page.waitForSelector('.cluster[data-mode="collapsed"]', { timeout: 25000 });
    await page.waitForTimeout(700);
    if ((await island.getAttribute('data-mode')) === 'collapsed') return;
  }
}
async function scenario(label, kind, wait = 1500) {
  await settled();
  await page.getByRole('button', { name: new RegExp(label) }).click();
  await page.waitForSelector(`.cluster[data-mode="notify"] .notice.kind-${kind}`, { timeout: 6000 });
  await page.waitForTimeout(wait);
}

// the mascot sheet
await page.setViewportSize({ width: 940, height: 1180 });
await page.goto(`http://127.0.0.1:${port}/?gallery`);
await page.waitForTimeout(600);
await page.screenshot({ path: 'docs/mascot-states.png', fullPage: true });

// the island
await page.setViewportSize({ width: 1280, height: 820 });
await page.goto(`http://127.0.0.1:${port}/?demo`);
await page.waitForSelector('.island');
await page.waitForTimeout(900);
await out('island-pill', { x: 440, y: 0, width: 400, height: 70 });
await settled();
await page.getByRole('button', { name: /Upload meeting notes/ }).click();
await page.waitForTimeout(300);
await out('island-thinking', strip);
await page.waitForSelector('.cluster[data-mode="notify"] .notice.kind-tasks-extracted', { timeout: 6000 });
await page.waitForTimeout(1500);
await out('island-extracted', strip);
await scenario('PR merged \\(unsure\\)', 'completion-proposal');
await out('island-proposal', strip);
await page.locator('.cluster[data-mode="notify"] .notice-actions .btn-ghost').click();
await scenario('PR merged \\(linked\\)', 'task-completed', 1000);
await out('island-celebrate', strip);
await scenario('Deadline approaching', 'deadline');
await out('island-alert', strip);
await settled();
await page.getByRole('button', { name: /Open Islet/ }).click();
await page.waitForTimeout(1300);
const panel = { x: 330, y: 0, width: 620, height: 640 };
await out('panel-tasks', panel);
await page.getByRole('tab', { name: /Activity/ }).click();
await page.waitForTimeout(350);
await out('panel-activity', panel);
await browser.close();
server.close();
console.log('screenshots written to docs/');
