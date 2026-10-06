// Records the leave and re-enter choreography as video and cuts contact sheets from it, so timing is real.
// usage: node e2e/motion.mjs [suck|slash|punch]   (output: e2e/out/motion-<name>-{leave,enter}.png)
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { launch, serveStatic } from './lib.mjs';

const style = process.argv[2] ?? 'suck';
const out = resolve('e2e/out');
const vdir = resolve(out, `video-${style}`);
rmSync(vdir, { recursive: true, force: true });
mkdirSync(vdir, { recursive: true });

const { server, port } = await serveStatic(resolve('packages/ui/dist'));
const browser = await launch();
const created = Date.now();
const context = await browser.newContext({ viewport: { width: 1280, height: 760 }, recordVideo: { dir: vdir, size: { width: 1280, height: 760 } } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${port}/?demo&enter=${style}`);
await page.waitForSelector('.cluster', { state: 'attached' });
await page.addScriptTag({
  content: `window.__log = []; new MutationObserver(() => { const c = document.querySelector('.cluster'); window.__log.push([Date.now(), c.dataset.mode, c.dataset.slot, c.dataset.fx ?? '']); }).observe(document.querySelector('.cluster'), { attributes: true });`,
});
await page.mouse.move(20, 740);
await page.waitForTimeout(1500);
await page.getByRole('button', { name: /PR merged \(linked\)/ }).click();
await page.waitForFunction(() => document.querySelector('.cluster')?.dataset.slot === 'side', null, { timeout: 8000 });
await page.waitForFunction(() => document.querySelector('.cluster')?.dataset.slot === 'near', null, { timeout: 20000 });
await page.waitForFunction(() => document.querySelector('.cluster')?.dataset.slot === 'pill' && !document.querySelector('.cluster')?.dataset.fx, null, { timeout: 8000 });
await page.waitForTimeout(600);
const log = await page.evaluate(() => window.__log);
await context.close();
await browser.close();
server.close();

const first = (pred) => log.find(pred)?.[0];
const leaveAt = first((l) => l[2] === 'side') - created;
const enterAt = first((l) => l[2] === 'near') - created;
const video = resolve(vdir, readdirSync(vdir).find((f) => f.endsWith('.webm')));
const sheet = (name, from, seconds) => {
  const frames = resolve(vdir, name);
  mkdirSync(frames, { recursive: true });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(Math.max(0, from / 1000)), '-t', String(seconds), '-i', video, '-vf', 'fps=25,crop=520:110:380:0,scale=iw*2:ih*2', `${frames}/f%03d.png`]);
  const files = readdirSync(frames).sort().map((f) => resolve(frames, f));
  execFileSync('montage', [...files.slice(0, 40), '-tile', '5x', '-geometry', '+3+3', '-background', '#222', resolve(out, `motion-${style}-${name}.png`)]);
};
sheet('leave', leaveAt - 700, 1.4);
sheet('enter', enterAt - 40, 1.6);
console.log(errors.length ? 'errors: ' + errors.join('\n') : 'no page errors', { leaveAt, enterAt });
