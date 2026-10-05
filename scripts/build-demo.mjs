// Builds a single self-contained HTML file with the interface and an in-page engine (no server, no network):
//   node scripts/build-demo.mjs   ->   dist-demo/islet-demo.html
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build } from 'vite';

process.env.VITE_DEMO_ONLY = '1';
const root = resolve('packages/ui');
const outDir = resolve('dist-demo/.build');

await build({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'warn', build: { outDir, emptyOutDir: true, assetsInlineLimit: 100_000_000 } });

let html = await readFile(join(outDir, 'index.html'), 'utf8');
const script = /<script type="module"[^>]*src="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>/.exec(html);
const style = /<link rel="stylesheet"[^>]*href="\.\/(assets\/[^"]+\.css)"[^>]*>/.exec(html);
if (!script || !style) throw new Error('Could not find the built script and stylesheet to inline.');

const js = (await readFile(join(outDir, script[1]), 'utf8')).replace(/<\/script/gi, '<\\/script');
const css = await readFile(join(outDir, style[1]), 'utf8');
html = html
  .replace(script[0], '')
  .replace(style[0], `<style>${css}</style>`)
  .replace('</body>', `<script type="module">${js}</script>\n  </body>`)
  .replace('<title>Islet</title>', '<title>Islet Demo</title>')
  .replace('<meta name="islet-token" content="__ISLET_TOKEN__" />\n', '');

// The page viewer supplies the document skeleton, so it takes just the title, styles and body content.
const fragment = `<title>Islet</title>\n<style>${css}</style>\n<div id="app"></div>\n<script type="module">${js}</script>\n`;

await mkdir(resolve('dist-demo'), { recursive: true });
await writeFile(resolve('dist-demo/islet-demo.html'), html);
await writeFile(resolve('dist-demo/islet-demo.fragment.html'), fragment);
await rm(outDir, { recursive: true, force: true });
console.log(`dist-demo/islet-demo.html  ${(html.length / 1024).toFixed(0)} kB (open it directly)`);
console.log(`dist-demo/islet-demo.fragment.html  ${(fragment.length / 1024).toFixed(0)} kB (for page viewers that add their own skeleton)`);
