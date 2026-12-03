import { timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { EngineError, IDLE_BEHAVIORS, MOTION_STYLES, SCENARIOS, runScenario } from '@islet/core';
import type { ActionId, ConfigPatch, ConfigStatus, Effort, Engine, NewTaskInput, Priority, Scenario, Settings, TaskPatch } from '@islet/core';
import { ConfigError } from './config';
import type { NoteSelection } from '@islet/core';

const MAX_BODY_BYTES = 1_000_000;
const SSE_PING_MS = 20_000;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface HttpOptions {
  engine: Engine;
  /** Secrets never pass through here; only whether they are set. */
  configStatus: () => ConfigStatus;
  updateConfig: (patch: ConfigPatch) => Promise<void>;
  testConnection: () => Promise<{ ok: boolean; message: string }>;
  pollNow: () => Promise<void>;
  uiDir?: string | undefined;
  token: string;
  /** Development mode: no token needed (the Vite dev server is not served by us) and the simulate endpoint is open. */
  dev: boolean;
  onError?: (error: unknown) => void;
}

export interface RunningServer {
  server: Server;
  port: number;
  close(): Promise<void>;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(json),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(json);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'That request is too large.');
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'The request body is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new HttpError(400, 'Expected a JSON object.');
  return parsed as Record<string, unknown>;
}

const text = (v: unknown, field: string, max: number): string | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'string') throw new HttpError(400, `“${field}” must be text.`);
  if (v.length > max) throw new HttpError(400, `“${field}” is too long.`);
  return v;
};
const oneOf = <T extends string>(v: unknown, field: string, allowed: readonly T[]): T | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || !allowed.includes(v as T)) throw new HttpError(400, `“${field}” must be one of ${allowed.join(', ')}.`);
  return v as T;
};
const flag = (v: unknown, field: string): boolean | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'boolean') throw new HttpError(400, `“${field}” must be true or false.`);
  return v;
};
const num = (v: unknown, field: string): number | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new HttpError(400, `“${field}” must be a number.`);
  return v;
};
const nullableText = (v: unknown, field: string, max: number): string | null | undefined => (v === null ? null : text(v, field, max));

const EFFORTS = ['S', 'M', 'L'] as const satisfies readonly Effort[];
const PRIORITIES = ['low', 'normal', 'high'] as const satisfies readonly Priority[];
const ACTIONS = ['accept', 'reject', 'undo', 'complete', 'open', 'dismiss', 'break', 'again', 'finish'] as const satisfies readonly ActionId[];

function define<T extends object>(entries: { [K in keyof T]: T[K] | undefined }): T {
  return Object.fromEntries(Object.entries(entries).filter(([, v]) => v !== undefined)) as T;
}

export function startHttpServer(options: HttpOptions & { port: number; host: string }): Promise<RunningServer> {
  const { engine, token, dev } = options;
  const allowedHosts = new Set<string>();
  const allowedOrigins = new Set<string>();

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (res.headersSent) return res.end();
      if (error instanceof HttpError) return send(res, error.status, { error: error.message });
      if (error instanceof EngineError) return send(res, error.code === 'not-found' ? 404 : 400, { error: error.message });
      if (error instanceof ConfigError) return send(res, 400, { error: error.message });
      options.onError?.(error);
      send(res, 500, { error: 'Something went wrong inside Islet.' });
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // A hostile web page can point its own domain at 127.0.0.1; refusing unknown Host headers stops that.
    if (!allowedHosts.has((req.headers.host ?? '').toLowerCase())) throw new HttpError(403, 'Unexpected host.');
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);

    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin)) throw new HttpError(403, 'Unexpected origin.');
    if (!dev) {
      const given = req.headers['x-islet-token'];
      if (typeof given !== 'string' || !safeEqual(given, token)) throw new HttpError(401, 'Missing or wrong access token.');
    }
    await api(req, res, url);
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const method = req.method ?? 'GET';
    const path = url.pathname;
    const done = () => send(res, 200, { snapshot: engine.snapshot() });

    if (path === '/api/state' && method === 'GET') return send(res, 200, { snapshot: engine.snapshot(), dev });
    if (path === '/api/events' && method === 'GET') return stream(req, res);

    if (path === '/api/focus' && method === 'POST') {
      const body = await readJson(req);
      const type = oneOf(body.type, 'type', ['start', 'preferences', 'pause', 'resume', 'stop', 'break', 'again', 'finish'] as const);
      if (!type) throw new HttpError(400, 'Choose a timer action.');
      if (type === 'start' || type === 'preferences') {
        const p = body.preferences;
        if (!p || typeof p !== 'object' || Array.isArray(p)) throw new HttpError(400, 'Choose timer preferences.');
        const values = p as Record<string, unknown>;
        const focusMinutes = num(values.focusMinutes, 'focusMinutes');
        const breakMinutes = num(values.breakMinutes, 'breakMinutes');
        const goalMinutes = num(values.goalMinutes, 'goalMinutes');
        const reminders = flag(values.reminders, 'reminders');
        if (focusMinutes === undefined || breakMinutes === undefined || goalMinutes === undefined || reminders === undefined) {
          throw new HttpError(400, 'Choose focus, break, daily goal and reminder settings.');
        }
        const preferences = { focusMinutes, breakMinutes, goalMinutes, reminders };
        if (type === 'start') engine.focus({ type, preferences, taskId: text(body.taskId, 'taskId', 100) });
        else engine.focus({ type, preferences });
      } else {
        const id = text(body.id, 'id', 100);
        if (!id) throw new HttpError(400, 'Select the current timer.');
        engine.focus({ type, id });
      }
      return done();
    }

    if (path === '/api/save/retry' && method === 'POST') {
      await engine.retrySave();
      return done();
    }
    if (path === '/api/welcome' && method === 'POST') {
      const b = await readJson(req);
      engine.finishWelcome(text(b.name, 'name', 24) ?? '', flag(b.complete, 'complete') ?? false);
      return done();
    }

    if ((path === '/api/notes' || path === '/api/notes/preview') && method === 'POST') {
      const b = await readJson(req);
      const source = oneOf(b.source, 'source', ['paste', 'file'] as const);
      const title = text(b.title, 'title', 200);
      const fileName = text(b.fileName, 'fileName', 260);
      const input = {
        text: text(b.text, 'text', 400_000) ?? '',
        ...(title ? { title } : {}),
        ...(source ? { source } : {}),
        ...(fileName ? { fileName } : {}),
      };
      if (path === '/api/notes/preview') return send(res, 200, await engine.previewNote(input));
      await engine.addNote(input);
      return done();
    }

    if ((path === '/api/notes/confirm' || path === '/api/notes/cancel') && method === 'POST') {
      const b = await readJson(req);
      const id = text(b.id, 'id', 100);
      if (!id) throw new HttpError(400, 'Choose a note to review.');
      if (path === '/api/notes/cancel') {
        engine.cancelNote(id);
        return send(res, 200, { ok: true });
      }
      if (!Array.isArray(b.tasks)) throw new HttpError(400, 'Expected a list of selected tasks.');
      const selections = b.tasks.map((item: unknown) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) throw new HttpError(400, 'Expected a task selection.');
        const row = item as Record<string, unknown>;
        const index = num(row.index, 'index');
        if (index === undefined) throw new HttpError(400, 'Each task needs its preview index.');
        if (row.links !== undefined && (!Array.isArray(row.links) || row.links.some((link) => typeof link !== 'string' || link.length > 2000))) {
          throw new HttpError(400, 'Expected a list of links.');
        }
        return define<NoteSelection>({
          index,
          title: text(row.title, 'title', 200),
          details: nullableText(row.details, 'details', 2000),
          due: nullableText(row.due, 'due', 20),
          effort: oneOf(row.effort, 'effort', EFFORTS),
          priority: oneOf(row.priority, 'priority', PRIORITIES),
          links: row.links as string[] | undefined,
        });
      });
      engine.confirmNote(id, selections);
      return done();
    }

    if (path === '/api/tasks' && method === 'POST') {
      const b = await readJson(req);
      const input = define<NewTaskInput>({
        title: text(b.title, 'title', 400) ?? '',
        details: text(b.details, 'details', 2000),
        due: text(b.due, 'due', 20),
        effort: oneOf(b.effort, 'effort', EFFORTS),
        priority: oneOf(b.priority, 'priority', PRIORITIES),
        parse: flag(b.parse, 'parse'),
      });
      engine.addTask(input);
      return done();
    }

    const task = /^\/api\/tasks\/([^/]+)(?:\/(complete|reopen|dismiss|restore))?$/.exec(path);
    if (task) {
      const id = decodeURIComponent(task[1]!);
      const verb = task[2];
      if (!verb && method === 'PATCH') {
        const b = await readJson(req);
        const patch = define<TaskPatch>({
          title: text(b.title, 'title', 400),
          details: nullableText(b.details, 'details', 2000),
          due: nullableText(b.due, 'due', 20),
          effort: oneOf(b.effort, 'effort', EFFORTS),
          priority: oneOf(b.priority, 'priority', PRIORITIES),
        });
        engine.updateTask(id, patch);
        return done();
      }
      if (verb && method === 'POST') {
        if (verb === 'complete') engine.completeTask(id, { by: 'user' });
        else if (verb === 'reopen') engine.reopenTask(id);
        else if (verb === 'restore') engine.restoreTask(id);
        else engine.dismissTask(id);
        return done();
      }
    }

    const proposal = /^\/api\/proposals\/([^/]+)\/(accept|reject)$/.exec(path);
    if (proposal && method === 'POST') {
      engine.resolveProposal(decodeURIComponent(proposal[1]!), proposal[2] === 'accept');
      return done();
    }

    const action = /^\/api\/notifications\/([^/]+)\/actions$/.exec(path);
    if (action && method === 'POST') {
      const b = await readJson(req);
      const id = oneOf(b.action, 'action', ACTIONS);
      if (!id) throw new HttpError(400, '“action” is required.');
      engine.act(decodeURIComponent(action[1]!), id);
      return done();
    }

    if (path === '/api/settings' && method === 'PUT') {
      const b = await readJson(req);
      const timezone = text(b.timezone, 'timezone', 80);
      engine.setSettings(
        define<Partial<Settings>>({
          professionalMode: flag(b.professionalMode, 'professionalMode'),
          motion: oneOf(b.motion, 'motion', MOTION_STYLES),
          islets: flag(b.islets, 'islets'),
          sound: flag(b.sound, 'sound'),
          soundVolume: num(b.soundVolume, 'soundVolume'),
          banners: flag(b.banners, 'banners'),
          idle: oneOf(b.idle, 'idle', IDLE_BEHAVIORS),
          idleSeconds: num(b.idleSeconds, 'idleSeconds'),
          focusMode: flag(b.focusMode, 'focusMode'),
          streakReminderHour: num(b.streakReminderHour, 'streakReminderHour'),
          autoCompleteAt: num(b.autoCompleteAt, 'autoCompleteAt'),
          askAt: num(b.askAt, 'askAt'),
          timezone,
        }),
      );
      return done();
    }

    if (path === '/api/config/test' && method === 'POST') return send(res, 200, await options.testConnection());
    if (path === '/api/config' && method === 'GET') return send(res, 200, options.configStatus());
    if (path === '/api/config' && method === 'PUT') {
      const b = await readJson(req);
      await options.updateConfig(
        define<ConfigPatch>({
          provider: oneOf(b.provider, 'provider', ['anthropic', 'openai-compatible'] as const),
          llmBaseUrl: nullableText(b.llmBaseUrl, 'llmBaseUrl', 400),
          llmApiKey: nullableText(b.llmApiKey, 'llmApiKey', 500),
          llmModel: nullableText(b.llmModel, 'llmModel', 140),
          anthropicApiKey: nullableText(b.anthropicApiKey, 'anthropicApiKey', 400),
          githubToken: nullableText(b.githubToken, 'githubToken', 400),
          icalUrl: nullableText(b.icalUrl, 'icalUrl', 2100),
          model: nullableText(b.model, 'model', 80),
        }),
      );
      return send(res, 200, options.configStatus());
    }
    if (path === '/api/poll' && method === 'POST') {
      await options.pollNow();
      return send(res, 200, { ok: true });
    }

    if (path === '/api/dev/simulate' && method === 'POST') {
      if (!dev) throw new HttpError(404, 'Not found.');
      const b = await readJson(req);
      const scenario = oneOf(
        b.scenario,
        'scenario',
        SCENARIOS.map((s) => s.id),
      ) as Scenario | undefined;
      if (!scenario) throw new HttpError(400, '“scenario” is required.');
      await runScenario(engine, scenario);
      return done();
    }

    throw new HttpError(404, 'Not found.');
  }

  function stream(req: IncomingMessage, res: ServerResponse): void {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      'x-content-type-options': 'nosniff',
    });
    const write = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    write('snapshot', engine.snapshot());
    const off = engine.subscribe((e) => (e.type === 'snapshot' ? write('snapshot', e.snapshot) : write('notification', e.notification)));
    const ping = setInterval(() => res.write(': ping\n\n'), SSE_PING_MS);
    req.on('close', () => {
      off();
      clearInterval(ping);
    });
  }

  async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
    const root = options.uiDir;
    if (!root) throw new HttpError(404, 'The interface is not bundled with this server. Use the Vite dev server.');
    const requested = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
    const file = normalize(join(root, requested));
    if (file !== root && !file.startsWith(root + sep)) throw new HttpError(403, 'Forbidden.');
    let info;
    try {
      info = await stat(file);
    } catch {
      throw new HttpError(404, 'Not found.');
    }
    if (!info.isFile()) throw new HttpError(404, 'Not found.');
    const ext = extname(file);
    const headers: Record<string, string> = {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    };
    let body: Buffer | string = await readFile(file);
    if (ext === '.html') {
      body = body.toString('utf8').replace('__ISLET_TOKEN__', token);
      headers['content-security-policy'] = CSP;
      headers['cache-control'] = 'no-store';
    } else {
      headers['cache-control'] = requested.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    }
    res.writeHead(200, { ...headers, 'content-length': Buffer.byteLength(body) });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      const port = (server.address() as { port: number }).port;
      for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
        allowedHosts.add(`${host}:${port}`);
        allowedOrigins.add(`http://${host}:${port}`);
      }
      if (dev) for (const host of ['127.0.0.1', 'localhost']) allowedOrigins.add(`http://${host}:5173`);
      resolve({
        server,
        port,
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}
