// Captures frames of the collapsed -> message -> collapsed transition so the mascot's path can be inspected.
import { resolve } from 'node:path';
import { launch, serveStatic } from './lib.mjs';

const { server, port } = await serveStatic(resolve('packages/ui/dist'));
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 600 }, deviceScaleFactor: 2 });
await page.goto(`http://127.0.0.1:${port}/?demo`);
await page.waitForSelector('.cluster', { state: 'attached' });
await page.mouse.move(20, 500);
for (let i = 0; i < 60; i++) {
  await page.waitForTimeout(700);
  if ((await page.locator('.cluster').getAttribute('data-mode')) === 'collapsed') break;
}
const clip = { x: 340, y: 0, width: 600, height: 170 };
await page.screenshot({ path: 'e2e/out/m0.png', clip });
await page.getByRole('button', { name: /PR merged \(linked\)/ }).click();
for (const [i, t] of [60, 90, 120, 160, 300, 900].entries()) {
  await page.waitForTimeout(i === 0 ? t : t - [60, 90, 120, 160, 300, 900][i - 1]);
  await page.screenshot({ path: `e2e/out/m${i + 1}.png`, clip });
}
await browser.close();
server.close();
