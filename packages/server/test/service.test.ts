import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createInitialState, type Snapshot } from '@islet/core';
import { createService } from '../src/service';
import type { Service, ServiceOptions } from '../src/service';
import { allowNativeStorageStartup, expectPrivateFiles, grantEveryoneRead, readWindowsDescriptors } from './file-privacy';

allowNativeStorageStartup();

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function boot(options: Partial<ServiceOptions> & { dataDir?: string } = {}) {
  const dataDir = options.dataDir ?? (await mkdtemp(join(tmpdir(), 'islet-svc-')));
  const service = await createService({ dataDir, port: 0, autoPoll: false, env: {}, ...options });
  cleanups.push(async () => {
    await service.stop();
    if (!options.dataDir) await rm(dataDir, { recursive: true, force: true });
  });
  return { service, dataDir };
}

function client(service: Service) {
  return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${service.url}${path}`, {
      method,
      headers: { 'x-islet-token': service.token, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const json = response.headers.get('content-type')?.includes('json') ? await response.json() : undefined;
    return { status: response.status, json: json as any, response };
  };
}

/** fetch will not let us lie about Host or Origin, so these requests are made by hand. */
function raw(service: Service, headers: Record<string, string>, path = '/api/state'): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: service.port, path, headers: { 'x-islet-token': service.token, ...headers } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end();
  });
}

describe('security', () => {
  it('requires the access token', async () => {
    const { service } = await boot();
    const call = client(service);
    expect((await call('GET', '/api/state', undefined, { 'x-islet-token': '' })).status).toBe(401);
    expect((await call('GET', '/api/state', undefined, { 'x-islet-token': 'wrong' })).status).toBe(401);
    expect((await call('GET', '/api/state')).status).toBe(200);
  });

  it('refuses requests addressed to any other host name (DNS rebinding)', async () => {
    const { service } = await boot();
    expect(await raw(service, { host: `evil.example.com:${service.port}` })).toBe(403);
    expect(await raw(service, { host: `127.0.0.1:${service.port}` })).toBe(200);
    expect(await raw(service, { host: `localhost:${service.port}` })).toBe(200);
  });

  it('refuses API calls that come from another web origin', async () => {
    const { service } = await boot();
    expect(await raw(service, { host: `127.0.0.1:${service.port}`, origin: 'https://evil.example.com' })).toBe(403);
    expect(await raw(service, { host: `127.0.0.1:${service.port}`, origin: `http://127.0.0.1:${service.port}` })).toBe(200);
  });

  it('sends no CORS headers, so other pages cannot read responses', async () => {
    const { service } = await boot();
    const { response } = await client(service)('GET', '/api/state');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('listens on the loopback interface only', async () => {
    const { service } = await boot();
    expect(service.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });
});

describe('static interface', () => {
  async function withUi() {
    const uiDir = await mkdtemp(join(tmpdir(), 'islet-ui-'));
    cleanups.push(() => rm(uiDir, { recursive: true, force: true }));
    await mkdir(join(uiDir, 'assets'));
    await writeFile(join(uiDir, 'index.html'), '<meta name="islet-token" content="__ISLET_TOKEN__"><script src="./assets/app.js"></script>');
    await writeFile(join(uiDir, 'assets', 'app.js'), 'console.log(1)');
    await writeFile(join(uiDir, '..', 'islet-secret.txt'), 'top secret').catch(() => {});
    return uiDir;
  }

  it('serves the page with the token filled in and a strict content security policy', async () => {
    const { service } = await boot({ uiDir: await withUi() });
    const res = await fetch(`${service.url}/`);
    const html = await res.text();
    expect(html).toContain(`content="${service.token}"`);
    expect(html).not.toContain('__ISLET_TOKEN__');
    const csp = res.headers.get('content-security-policy')!;
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get('cache-control')).toBe('no-store');

    const asset = await fetch(`${service.url}/assets/app.js`);
    expect(asset.headers.get('content-type')).toContain('javascript');
    expect(asset.headers.get('cache-control')).toContain('immutable');
  });

  it('does not serve files outside the interface folder', async () => {
    const { service } = await boot({ uiDir: await withUi() });
    for (const path of ['/../islet-secret.txt', '/%2e%2e/islet-secret.txt', '/assets/../../islet-secret.txt']) {
      const status = await raw(service, { host: `127.0.0.1:${service.port}` }, path);
      expect([403, 404]).toContain(status);
    }
  });

  it('explains itself when there is no interface to serve', async () => {
    const { service } = await boot();
    const res = await fetch(`${service.url}/`);
    expect(res.status).toBe(404);
  });
});

describe('API', () => {
  it('previews, validates and confirms a review only once over HTTP', async () => {
    const { service } = await boot();
    const call = client(service);
    const result = await call('POST', '/api/notes/preview', { text: '- [ ] Call Dana tomorrow\n- [ ] Book the room' });
    expect(result.status).toBe(200);
    const { id, tasks } = result.json;
    expect(tasks).toHaveLength(2);
    expect(service.engine.snapshot().state.notes).toEqual([]);
    for (const invalid of [null, [null], [{}], [{ index: 0, effort: 'XL' }], [{ index: 0, due: 'Monday' }]]) {
      expect((await call('POST', '/api/notes/confirm', { id, tasks: invalid })).status).toBe(400);
    }
    const review = { id, tasks: [{ index: 0, title: 'Chat with Dana', due: null, priority: 'high' }] };
    const saved = await call('POST', '/api/notes/confirm', review);
    expect(saved.status).toBe(200);
    expect(saved.json.snapshot.state.tasks).toMatchObject([{ title: 'Chat with Dana', priority: 'high', origin: 'note' }]);
    expect(saved.json.snapshot.state.tasks[0].due).toBeUndefined();
    expect((await call('POST', '/api/notes/confirm', review)).status).toBe(404);
    expect(service.engine.snapshot().state.notes).toHaveLength(1);
  });

  it('cancels a preview without saving any notes or tasks over HTTP', async () => {
    const { service } = await boot();
    const call = client(service);
    const result = await call('POST', '/api/notes/preview', { text: '- [ ] Call Dana' });
    expect(result.status).toBe(200);
    const { id } = result.json;
    expect((await call('POST', '/api/notes/cancel', { id })).status).toBe(200);
    expect((await call('POST', '/api/notes/confirm', { id, tasks: [{ index: 0 }] })).status).toBe(404);
    expect(service.engine.snapshot().state.notes).toEqual([]);
    expect(service.engine.snapshot().state.tasks).toEqual([]);
  });

  it('turns a note into tasks, and a task into XP', async () => {
    const { service } = await boot();
    const call = client(service);
    const note = await call('POST', '/api/notes', { title: 'Kickoff', text: '- [ ] Send the deck by Friday\n- [ ] Book the room' });
    expect(note.status).toBe(200);
    const snapshot: Snapshot = note.json.snapshot;
    expect(snapshot.state.tasks.map((t) => t.title)).toEqual(['Send the deck', 'Book the room']);
    expect(snapshot.state.notes[0]).toMatchObject({ title: 'Kickoff', agent: 'offline' });

    const id = snapshot.state.tasks[0]!.id;
    const done = await call('POST', `/api/tasks/${id}/complete`);
    expect(done.json.snapshot.state.progress.xp).toBeGreaterThan(0);
    const undone = await call('POST', `/api/tasks/${id}/reopen`);
    expect(undone.json.snapshot.state.progress.xp).toBe(0);
    const gone = await call('POST', `/api/tasks/${id}/dismiss`);
    expect(gone.json.snapshot.state.tasks.find((t: any) => t.id === id).status).toBe('dismissed');
    const restored = await call('POST', `/api/tasks/${id}/restore`);
    expect(restored.status).toBe(200);
    expect(restored.json.snapshot.state.tasks).toEqual(undone.json.snapshot.state.tasks);
    expect(restored.json.snapshot.state.progress).toEqual(undone.json.snapshot.state.progress);
    await call('POST', `/api/tasks/${id}/complete`);
    expect((await call('POST', `/api/tasks/${id}/restore`)).status).toBe(400);
  });

  it('adds and edits tasks', async () => {
    const { service } = await boot();
    const call = client(service);
    const added = await call('POST', '/api/tasks', { title: 'Call Dana tomorrow at 3pm', parse: true });
    const task = added.json.snapshot.state.tasks[0];
    expect(task).toMatchObject({ title: 'Call Dana', origin: 'manual' });
    expect(task.due).toMatch(/T15:00$/);
    const edited = await call('PATCH', `/api/tasks/${task.id}`, { priority: 'high', due: null, details: 'Bring the contract' });
    expect(edited.json.snapshot.state.tasks[0]).toMatchObject({ priority: 'high', details: 'Bring the contract' });
    expect(edited.json.snapshot.state.tasks[0].due).toBeUndefined();
  });

  it('answers bad input with a clear message and the right status', async () => {
    const { service } = await boot();
    const call = client(service);
    const task = (await call('POST', '/api/tasks', { title: 'Send the deck' })).json.snapshot.state.tasks[0];
    expect((await call('PATCH', `/api/tasks/${task.id}`, { due: 'next tuesday' })).json.error).toMatch(/Dates look like/);
    expect((await call('PATCH', `/api/tasks/${task.id}`, { effort: 'XL' })).status).toBe(400);
    expect((await call('POST', '/api/tasks', { title: 42 })).status).toBe(400);
    expect((await call('POST', '/api/tasks', '{ not json')).status).toBe(400);
    expect((await call('POST', '/api/tasks', '[]')).status).toBe(400);
    expect((await call('POST', '/api/notes', { text: '   ' })).json.error).toMatch(/empty/);
    expect((await call('POST', '/api/tasks/nope/complete')).status).toBe(404);
    expect((await call('GET', '/api/nothing')).status).toBe(404);
    expect((await call('POST', '/api/notes', { text: 'x'.repeat(401_000) })).status).toBe(400);
    expect((await call('POST', '/api/notes', { text: 'x'.repeat(1_100_000) })).status).toBe(413);
  });

  it('settles suggestions and notification actions over HTTP', async () => {
    const { service } = await boot();
    const call = client(service);
    const events: any[] = [];
    service.engine.subscribe((e) => e.type === 'notification' && events.push(e.notification));
    await call('POST', '/api/tasks', { title: 'Fix login redirect bug' });
    await service.engine.ingestEvents([{ id: 'e1', source: 'github', kind: 'pr_merged', title: 'Fix login redirect loop on Safari', at: new Date().toISOString(), repo: 'acme/web', number: 142 }]);
    const ask = events.find((n) => n.kind === 'completion-proposal');
    expect(ask).toBeDefined();
    const accepted = await call('POST', `/api/notifications/${ask.id}/actions`, { action: 'accept' });
    expect(accepted.json.snapshot.state.tasks[0].status).toBe('done');
    expect((await call('POST', `/api/notifications/${ask.id}/actions`, { action: 'explode' })).status).toBe(400);
    expect((await call('POST', '/api/proposals/missing/accept')).status).toBe(404);
  });

  it('updates settings and rejects nonsense', async () => {
    const { service } = await boot();
    const call = client(service);
    const ok = await call('PUT', '/api/settings', { professionalMode: true, streakReminderHour: 20 });
    expect(ok.json.snapshot.state.settings).toMatchObject({ professionalMode: true, streakReminderHour: 20 });
    expect((await call('PUT', '/api/settings', { professionalMode: 'yes' })).status).toBe(400);
    const punched = await call('PUT', '/api/settings', { motion: 'punch' });
    expect(punched.json.snapshot.state.settings.motion).toBe('punch');
    expect((await call('PUT', '/api/settings', { motion: 'explode' })).status).toBe(400);
    expect((await call('PUT', '/api/settings', { timezone: 'Mars/Olympus' })).status).toBe(400);
    expect((await call('PUT', '/api/settings', { askAt: 0.9, autoCompleteAt: 0.5 })).status).toBe(400);
  });
});

describe('connections', () => {
  it('stores secrets privately, reports only whether they are set, and switches the agent', async () => {
    const { service, dataDir } = await boot();
    const call = client(service);
    expect((await call('GET', '/api/state')).json.snapshot.runtime.agentMode).toBe('offline');

    const saved = await call('PUT', '/api/config', { anthropicApiKey: 'sk-ant-secret-key-1234567890', githubToken: 'ghp_secrettoken12345', icalUrl: 'webcal://cal.example.com/abc-secret.ics' });
    expect(saved.status).toBe(200);
    expect(saved.json.anthropic).toMatchObject({ configured: true, source: 'file' });
    expect(saved.json.github).toMatchObject({ configured: true });
    expect(saved.json.calendar).toMatchObject({ configured: true });
    expect(JSON.stringify(saved.json)).not.toMatch(/secret/);
    await expectPrivateFiles(join(dataDir, 'config.json'));

    const state = (await call('GET', '/api/state')).json.snapshot;
    expect(state.runtime.agentMode).toBe('claude');
    expect(JSON.stringify(state)).not.toMatch(/sk-ant-secret|ghp_secret/);

    const removed = await call('PUT', '/api/config', { anthropicApiKey: null });
    expect(removed.json.anthropic.configured).toBe(false);
    expect((await call('GET', '/api/state')).json.snapshot.runtime.agentMode).toBe('offline');
  });

  it('rejects a malformed secret without changing anything', async () => {
    const { service } = await boot();
    const call = client(service);
    const bad = await call('PUT', '/api/config', { icalUrl: 'http://insecure.example.com/a.ics' });
    expect(bad.status).toBe(400);
    expect((await call('GET', '/api/config')).json.calendar.configured).toBe(false);
  });
});

describe('live updates', () => {
  it('streams the current state first, then every change and notification', async () => {
    const { service } = await boot();
    const response = await fetch(`${service.url}/api/events`, { headers: { 'x-islet-token': service.token } });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const seen: Array<{ event: string; data: any }> = [];
    const readUntil = async (done: () => boolean) => {
      const deadline = Date.now() + 5000;
      while (!done() && Date.now() < deadline) {
        const { value } = await reader.read();
        buffer += decoder.decode(value, { stream: true });
        let i;
        while ((i = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, i);
          buffer = buffer.slice(i + 2);
          const event = /^event: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (event && data) seen.push({ event, data: JSON.parse(data) });
        }
      }
    };

    await readUntil(() => seen.length >= 1);
    expect(seen[0]!.event).toBe('snapshot');
    expect(seen[0]!.data.state.tasks).toEqual([]);

    await client(service)('POST', '/api/tasks', { title: 'Streamed task' });
    service.engine.announce({ kind: 'info', mood: 'chatty', text: 'hello', priority: 0, actions: [], ttlMs: 1000 });
    await readUntil(() => seen.some((s) => s.event === 'notification'));
    await reader.cancel();

    expect(seen.some((s) => s.event === 'snapshot' && s.data.state.tasks[0]?.title === 'Streamed task')).toBe(true);
    expect(seen.find((s) => s.event === 'notification')!.data.text).toBe('hello');
    const revs = seen.filter((s) => s.event === 'snapshot').map((s) => s.data.rev);
    expect(revs).toEqual([...revs].sort((a, b) => a - b));
  });

  it('requires the token for the stream too', async () => {
    const { service } = await boot();
    expect((await fetch(`${service.url}/api/events`)).status).toBe(401);
  });
});

describe('persistence', () => {
  it.runIf(process.platform === 'win32')('privatizes legacy settings, tasks, and recovery files on startup', async () => {
    const parent = await mkdtemp(join(tmpdir(), 'islet-upgrade-'));
    cleanups.push(() => rm(parent, { recursive: true, force: true }));
    await grantEveryoneRead(parent, true);
    const dataDir = join(parent, "Islet's [test] data");
    await mkdir(dataDir);
    const state = createInitialState('UTC');
    state.settings.professionalMode = true;
    const configFile = join(dataDir, 'Config.JSON');
    const stateFile = join(dataDir, 'state.json');
    const backupFile = join(dataDir, 'state.json.corrupt-1700000000000');
    const unrelatedFile = join(parent, 'unrelated.txt');
    await writeFile(configFile, JSON.stringify({ model: 'claude-test-model' }));
    await writeFile(stateFile, JSON.stringify(state));
    await writeFile(backupFile, 'synthetic damaged state');
    await writeFile(unrelatedFile, 'synthetic unrelated file');
    const legacy = [configFile, stateFile, backupFile, configFile + '.tmp', stateFile + '.tmp'];
    await writeFile(configFile + '.tmp', 'synthetic interrupted config');
    await writeFile(stateFile + '.tmp', 'synthetic interrupted state');
    for (const file of legacy) await grantEveryoneRead(file);
    const before = await readWindowsDescriptors([...legacy, unrelatedFile]);
    for (const acl of before) expect(acl.grants.some(rule => rule.sid === 'S-1-1-0' && rule.readData)).toBe(true);

    const { service } = await boot({ dataDir });
    expect(service.config.model()).toBe('claude-test-model');
    expect(service.engine.snapshot().state.settings.professionalMode).toBe(true);
    await service.engine.flush();
    expect(await readFile(backupFile, 'utf8')).toBe('synthetic damaged state');
    const leftovers = (await readdir(dataDir)).filter(name => name.endsWith('.tmp'));
    await expectPrivateFiles(configFile, stateFile, backupFile, ...leftovers.map(name => join(dataDir, name)));
    const [unrelated] = await readWindowsDescriptors([unrelatedFile]);
    expect(unrelated).toEqual(before.at(-1));

    await service.config.update({ model: 'claude-test-update' });
    service.engine.setSettings({ professionalMode: false });
    await service.engine.flush();
    await expectPrivateFiles(configFile, stateFile);
  }, 30_000);

  it('keeps tasks and progress across a restart', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'islet-persist-'));
    cleanups.push(() => rm(dataDir, { recursive: true, force: true }));
    const first = await createService({ dataDir, port: 0, autoPoll: false, env: {} });
    await client(first)('POST', '/api/tasks', { title: 'Remember me' });
    const id = first.engine.snapshot().state.tasks[0]!.id;
    await client(first)('POST', `/api/tasks/${id}/complete`);
    await first.stop();

    expect(JSON.parse(await readFile(join(dataDir, 'state.json'), 'utf8')).tasks[0].title).toBe('Remember me');
    const second = await createService({ dataDir, port: 0, autoPoll: false, env: {} });
    cleanups.push(() => second.stop());
    const state = second.engine.snapshot().state;
    expect(state.tasks[0]).toMatchObject({ title: 'Remember me', status: 'done' });
    expect(state.progress.xp).toBeGreaterThan(0);
  });
});

describe('development mode', () => {
  it('lets the Vite dev server in without a token and exposes the simulator', async () => {
    const { service } = await boot({ dev: true });
    const open = await fetch(`${service.url}/api/state`);
    expect(open.status).toBe(200);
    expect(((await open.json()) as { dev: boolean }).dev).toBe(true);
    const sim = await fetch(`${service.url}/api/dev/simulate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scenario: 'sample-note' }) });
    expect(sim.status).toBe(200);
    expect(((await sim.json()) as { snapshot: Snapshot }).snapshot.state.tasks.length).toBeGreaterThan(3);
    expect(await raw(service, { host: `evil.example.com:${service.port}` })).toBe(403);
  });

  it('keeps the simulator closed in normal mode', async () => {
    const { service } = await boot();
    const res = await client(service)('POST', '/api/dev/simulate', { scenario: 'sample-note' });
    expect(res.status).toBe(404);
  });
});

describe('any model provider', () => {
  const chat = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

  it('saves an OpenAI-compatible connection, tests it, and reads notes with it', async () => {
    const requests: Array<{ url: string; body: any }> = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      requests.push({ url: String(url), body: JSON.parse(String(init.body)) });
      const wantsTasks = JSON.stringify(JSON.parse(String(init.body)).messages).includes('<note');
      return chat(wantsTasks ? JSON.stringify({ summary: 'One task.', tasks: [{ title: 'Email Dana', effort: 'S', priority: 'normal' }] }) : 'OK');
    }) as unknown as typeof fetch;
    const { service } = await boot({ fetch: fakeFetch });
    const call = client(service);

    expect((await call('POST', '/api/config/test')).json).toMatchObject({ ok: false });
    expect((await call('PUT', '/api/config', { provider: 'openai-compatible', llmBaseUrl: 'ftp://nope' })).status).toBe(400);

    const saved = await call('PUT', '/api/config', { provider: 'openai-compatible', llmBaseUrl: 'http://localhost:11434/v1/', llmModel: 'llama3.1:8b' });
    expect(saved.json.provider).toBe('openai-compatible');
    expect(saved.json.llm).toMatchObject({ configured: true, baseUrl: 'http://localhost:11434/v1', model: 'llama3.1:8b', hasKey: false });

    const tested = await call('POST', '/api/config/test');
    expect(tested.json.ok).toBe(true);
    expect(tested.json.message).toMatch(/llama3\.1:8b answered/);
    expect(requests[0]!.url).toBe('http://localhost:11434/v1/chat/completions');

    const noted = await call('POST', '/api/notes', { title: 'Sync', text: 'We should email Dana the notes.' });
    expect(noted.status).toBe(200);
    expect(noted.json.snapshot.runtime.agentMode).toBe('llm');
    expect(noted.json.snapshot.state.tasks.map((t: any) => t.title)).toContain('Email Dana');
  });

  it('falls back to the offline parser and says why when the local server is down', async () => {
    const down = (async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    }) as unknown as typeof fetch;
    const { service } = await boot({ fetch: down });
    const call = client(service);
    await call('PUT', '/api/config', { provider: 'openai-compatible', llmBaseUrl: 'http://localhost:11434/v1', llmModel: 'llama3.1' });
    const noted = await call('POST', '/api/notes', { title: 'Sync', text: '- [ ] Email Dana' });
    expect(noted.json.snapshot.runtime.agentMode).toBe('offline');
    expect((await call('GET', '/api/config')).json.llm.lastError).toBe('Nothing is listening at localhost:11434. Is the server running?');
  });
});
