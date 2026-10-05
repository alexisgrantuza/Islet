import { resolve } from 'node:path';
import { launch, serveStatic } from './lib.mjs';

const { server, port } = await serveStatic(resolve('packages/ui/dist'));
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 940, height: 1180 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForTimeout(700);
await page.screenshot({ path: 'e2e/out/gallery.png', fullPage: true });
await browser.close();
server.close();
console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'no console errors');
