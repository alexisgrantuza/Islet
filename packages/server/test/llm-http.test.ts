import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createService } from '../src/service';
import type { Service } from '../src/service';
import { allowNativeStorageStartup } from './file-privacy';

allowNativeStorageStartup();

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Seen {
  auth: string | undefined;
  body: Record<string, any>;
}

/**
 * A stand-in for Moonshot's Kimi API, as far as it is publicly described: an OpenAI-style chat endpoint behind a bearer
 * key, a model that thinks before it answers (the reasoning arrives beside the answer, in `reasoning_content`), sampling
 * settings that cannot be changed, and a reply that is cut off when thinking uses up the allowance. It is a real HTTP
 * server, so the requests go through the real network stack and not an injected fetch.
 */
async function moonshot(options: { thinkMs?: number; allowance?: number; ceiling?: number } = {}) {
  const seen: Seen[] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      void (async () => {
        const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as Record<string, any>;
        seen.push({ auth: req.headers.authorization, body });
        const send = (status: number, data: unknown) => {
          res.writeHead(status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(data));
        };
        if (req.url !== '/v1/chat/completions') return send(404, { error: { message: 'Not found', type: 'resource_not_found_error' } });
        if (req.headers.authorization !== 'Bearer sk-moonshot-test') return send(401, { error: { message: 'Invalid Authentication', type: 'invalid_authentication_error' } });
        if (body.model !== 'kimi-k2.6') return send(404, { error: { message: `Not found the model ${body.model}`, type: 'resource_not_found_error' } });
        if (body.temperature !== undefined && body.temperature !== 1) {
          return send(400, { error: { message: 'invalid temperature: only 1 is allowed for this model', type: 'invalid_request_error' } });
        }
        const wantsTasks = JSON.stringify(body.messages).includes('<note');
        await sleep(wantsTasks ? (options.thinkMs ?? 0) : 5);
        const answer = wantsTasks
          ? JSON.stringify({
              summary: 'One task.',
              tasks: [{ title: 'Send the signed contract to Acme', details: 'Owner: Dana', due: '2026-10-09T15:00', effort: 'S', priority: 'high', links: [], duplicate_of: null }],
            })
          : 'OK';
        const reasoning = 'Let me go through the note line by line. '.repeat(wantsTasks ? 40 : 1);
        // Roughly four characters to a token. Thinking comes first, so a small allowance is gone before the answer starts.
        const allowance = Math.min(body.max_tokens ?? options.allowance ?? Infinity, options.ceiling ?? Infinity);
        const needed = Math.ceil((reasoning.length + answer.length) / 4);
        if (needed > allowance) {
          return send(200, {
            id: 'cmpl-1',
            object: 'chat.completion',
            model: 'kimi-k2.6',
            choices: [{ index: 0, finish_reason: 'length', message: { role: 'assistant', content: '', reasoning_content: reasoning.slice(0, allowance * 4) } }],
          });
        }
        send(200, {
          id: 'cmpl-1',
          object: 'chat.completion',
          model: 'kimi-k2.6',
          choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: answer, reasoning_content: reasoning } }],
        });
      })();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return { seen, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` };
}

async function boot(): Promise<{ service: Service; call: (method: string, path: string, body?: unknown) => Promise<{ status: number; json: any }> }> {
  const dataDir = await mkdtemp(join(tmpdir(), 'islet-kimi-'));
  const service = await createService({ dataDir, port: 0, autoPoll: false, env: {} });
  cleanups.push(async () => {
    await service.stop();
    await rm(dataDir, { recursive: true, force: true });
  });
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${service.url}${path}`, {
      method,
      headers: { 'x-islet-token': service.token, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, json: (await response.json()) as any };
  };
  return { service, call };
}

const connect = (call: Awaited<ReturnType<typeof boot>>['call'], baseUrl: string, patch: Record<string, unknown> = {}) =>
  call('PUT', '/api/config', { provider: 'openai-compatible', llmBaseUrl: baseUrl, llmModel: 'kimi-k2.6', llmApiKey: 'sk-moonshot-test', ...patch });

const NOTE = 'Product sync\n\n- Dana to send the signed contract to Acme by Friday 3pm. This is urgent.\n- Next sync is Thursday.';

describe('a thinking model behind a real HTTP endpoint', () => {
  it('connects, reads a note it had to think about, and the tasks arrive', async () => {
    const api = await moonshot({ thinkMs: 350 });
    const { call } = await boot();
    const saved = await connect(call, api.url);
    expect(saved.json.llm).toMatchObject({ configured: true, baseUrl: api.url, model: 'kimi-k2.6', hasKey: true });
    expect(JSON.stringify(saved.json)).not.toContain('sk-moonshot-test');

    const tested = await call('POST', '/api/config/test');
    expect(tested.json).toMatchObject({ ok: true });
    expect(tested.json.message).toMatch(/kimi-k2\.6 answered/);

    const started = Date.now();
    const noted = await call('POST', '/api/notes', { title: 'Product sync', text: NOTE, source: 'file', fileName: 'product-sync.md' });
    expect(Date.now() - started).toBeGreaterThanOrEqual(300);
    expect(noted.status).toBe(200);
    expect(noted.json.snapshot.runtime.agentMode).toBe('llm');
    const [task] = noted.json.snapshot.state.tasks;
    expect(task).toMatchObject({ title: 'Send the signed contract to Acme', priority: 'high' });
    expect(noted.json.snapshot.state.notes[0].agent).toBe('llm');
    expect((await call('GET', '/api/config')).json.llm.lastError).toBeUndefined();

    // What went over the wire: the key, the model, JSON mode, and none of the sampling settings Moonshot fixes.
    const sent = api.seen.filter((s) => JSON.stringify(s.body.messages).includes('<note'));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.auth).toBe('Bearer sk-moonshot-test');
    expect(Object.keys(sent[0]!.body).sort()).toEqual(['messages', 'model', 'response_format', 'stream']);
    expect(JSON.stringify(sent[0]!.body.messages)).toContain('send the signed contract to Acme');
  });

  it('asks again with room when its thinking uses up the default allowance, and remembers', async () => {
    const api = await moonshot({ allowance: 400 });
    const { call } = await boot();
    await connect(call, api.url);

    const first = await call('POST', '/api/notes', { title: 'Product sync', text: NOTE });
    expect(first.json.snapshot.runtime.agentMode).toBe('llm');
    expect(first.json.snapshot.state.tasks).toHaveLength(1);
    const taskCalls = () => api.seen.filter((s) => JSON.stringify(s.body.messages).includes('<note'));
    expect(taskCalls().map((s) => s.body.max_tokens)).toEqual([undefined, 16384]);

    await call('POST', '/api/notes', { title: 'Another', text: NOTE.replace('Acme', 'Globex') });
    expect(taskCalls().map((s) => s.body.max_tokens)).toEqual([undefined, 16384, 16384]);
    expect((await call('GET', '/api/config')).json.llm.lastError).toBeUndefined();
  });

  it('says the allowance was the problem when a bigger one does not help either', async () => {
    const api = await moonshot({ allowance: 200, ceiling: 300 });
    const { call } = await boot();
    await connect(call, api.url);
    const noted = await call('POST', '/api/notes', { title: 'Product sync', text: '- [ ] Email Dana' });
    // The built-in parser still reads the note, and the settings say why the model could not.
    expect(noted.json.snapshot.runtime.agentMode).toBe('offline');
    expect(noted.json.snapshot.state.tasks.map((t: any) => t.title)).toEqual(['Email Dana']);
    const asked = api.seen.filter((s) => JSON.stringify(s.body.messages).includes('<note'));
    expect(asked.map((s) => s.body.max_tokens)).toEqual([undefined, 16384]);
    expect((await call('GET', '/api/config')).json.llm.lastError).toMatch(/^The model ran out of room before it finished answering/);
  });

  it('falls back to the built-in parser with a plain reason when the key is wrong', async () => {
    const api = await moonshot();
    const { call } = await boot();
    await connect(call, api.url, { llmApiKey: 'sk-wrong' });
    const tested = await call('POST', '/api/config/test');
    expect(tested.json).toEqual({ ok: false, message: 'The server rejected the API key.' });
    const noted = await call('POST', '/api/notes', { title: 'Sync', text: '- [ ] Email Dana' });
    expect(noted.json.snapshot.runtime.agentMode).toBe('offline');
    expect(noted.json.snapshot.state.tasks.map((t: any) => t.title)).toEqual(['Email Dana']);
    expect((await call('GET', '/api/config')).json.llm.lastError).toBe('The server rejected the API key.');
  });

  it('points at the model name when the server does not know it', async () => {
    const api = await moonshot();
    const { call } = await boot();
    await connect(call, api.url, { llmModel: 'kimi-k2.5-typo' });
    const tested = await call('POST', '/api/config/test');
    expect(tested.json.ok).toBe(false);
    expect(tested.json.message).toMatch(/not at that address or model name/);
  });
});
