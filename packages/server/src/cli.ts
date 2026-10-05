import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createService } from './service';

const here = dirname(fileURLToPath(import.meta.url));

function findUiDir(): string | undefined {
  const candidates = [process.env.ISLET_UI_DIR, resolve(here, '../../ui/dist'), resolve(here, '../ui/dist')];
  return candidates.find((dir): dir is string => Boolean(dir) && existsSync(resolve(dir!, 'index.html')));
}

const dev = process.env.ISLET_DEV === '1' || process.argv.includes('--dev');
const port = Number(process.env.ISLET_PORT ?? process.env.PORT ?? 4317);

try {
  const uiDir = findUiDir();
  const service = await createService({
    port,
    dev,
    ...(uiDir ? { uiDir } : {}),
    log: (message) => console.error(`[islet] ${message}`),
  });
  console.log(`Islet is running at ${service.url}${dev ? ' (development mode)' : ''}`);
  if (!uiDir) console.log('No built interface found. Run "npm run build" first, or use "npm run dev" for the Vite dev server.');
  console.log(`Data folder: ${service.config.dir}`);

  const shutdown = () => {
    service.stop().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} catch (error) {
  const code = (error as NodeJS.ErrnoException).code;
  console.error(code === 'EADDRINUSE' ? `Port ${port} is already in use. Set ISLET_PORT to another port.` : error);
  process.exit(1);
}
