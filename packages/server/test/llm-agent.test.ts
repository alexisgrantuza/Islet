import { describe, expect, it } from 'vitest';
import type { ExtractionInput, MatchInput } from '@islet/core';
import { LlmAgent, LlmFormatError, LlmHttpError, LlmTruncatedError, explainLlmError, extractJson } from '../src/agents/llm';

type Call = { url: string; headers: Record<string, string>; body: Record<string, any> };

/** A fake OpenAI-compatible server. Each reply is the `content` of the first choice, a whole choice, or an HTTP error. */
function fakeServer(replies: Array<string | { status: number; body?: string } | { choice: Record<string, unknown> }>) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const reply = replies[Math.min(calls.length - 1, replies.length - 1)]!;
    if (typeof reply === 'string') return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: reply } }] }), { status: 200 });
    if ('choice' in reply) return new Response(JSON.stringify({ choices: [reply.choice] }), { status: 200 });
    return new Response(reply.body ?? '{}', { status: reply.status });
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

const extraction: ExtractionInput = {
  title: 'Kickoff',
  text: '- Dana to send the contract by Friday',
  openTasks: [{ id: 'task_1', title: 'Update the pricing page' }],
  now: new Date('2026-10-04T10:00:00Z'),
  timezone: 'UTC',
};

const match: MatchInput = {
  events: [{ id: 'evt_1', kind: 'pr_merged', title: 'Fix login', at: '2026-10-04T09:00:00Z', source: 'github' }],
  openTasks: [{ id: 'task_1', title: 'Fix login redirect', links: [] }],
  now: new Date('2026-10-04T10:00:00Z'),
  timezone: 'UTC',
};

const good = JSON.stringify({
  summary: 'Found one task.',
  tasks: [{ title: ' Send the signed   contract ', details: 'Owner: Dana', due: '2026-10-09', effort: 'M', priority: 'high', links: [], duplicate_of: null }],
});

describe('LlmAgent request', () => {
  it('posts to the chat completions endpoint with the key, the model and JSON mode', async () => {
    const { fetchFn, calls } = fakeServer([good]);
    await new LlmAgent({ baseUrl: 'https://api.example.com/v1', apiKey: 'sk-test', model: 'gpt-test', fetch: fetchFn }).extractTasks(extraction);
    const call = calls[0]!;
    expect(call.url).toBe('https://api.example.com/v1/chat/completions');
    expect(call.headers.authorization).toBe('Bearer sk-test');
    expect(call.body.model).toBe('gpt-test');
    expect(call.body.response_format).toEqual({ type: 'json_object' });
    expect(call.body.messages[0].role).toBe('system');
    expect(call.body.messages[0].content).toContain('Reply with ONLY one JSON object');
    expect(call.body.messages[1].content).toContain('Dana to send the contract');
  });

  it('sends no Authorization header for a local server that needs no key', async () => {
    const { fetchFn, calls } = fakeServer([good]);
    await new LlmAgent({ baseUrl: 'http://localhost:11434/v1', model: 'llama3.1', fetch: fetchFn }).extractTasks(extraction);
    expect(calls[0]!.headers).not.toHaveProperty('authorization');
  });
});

describe('LlmAgent reply handling', () => {
  it('reads a clean answer and tidies it', async () => {
    const { fetchFn } = fakeServer([good]);
    const result = await new LlmAgent({ baseUrl: 'http://x/v1', model: 'm', fetch: fetchFn }).extractTasks(extraction);
    expect(result.agent).toBe('llm');
    expect(result.tasks).toEqual([
      { title: 'Send the signed contract', details: 'Owner: Dana', due: '2026-10-09', effort: 'M', priority: 'high', links: [] },
    ]);
  });

  it('copes with reasoning blocks, code fences and chatter around the JSON', async () => {
    const wrapped = `<think>The user wants tasks...</think>\nSure! Here you go:\n\`\`\`json\n${good}\n\`\`\`\nHope that helps.`;
    const { fetchFn } = fakeServer([wrapped]);
    const result = await new LlmAgent({ baseUrl: 'http://x/v1', model: 'm', fetch: fetchFn }).extractTasks(extraction);
    expect(result.tasks).toHaveLength(1);
  });

  it('fills in fields a small model left out and drops what is invalid', async () => {
    const sloppy = JSON.stringify({
      tasks: [
        { title: 'Call Dana', due: 'next tuesday', duplicate_of: 'task_unknown' },
        { title: 'Update pricing', effort: 'L', duplicate_of: 'task_1' },
        { title: '   ' },
      ],
    });
    const { fetchFn } = fakeServer([sloppy]);
    const result = await new LlmAgent({ baseUrl: 'http://x/v1', model: 'm', fetch: fetchFn }).extractTasks(extraction);
    expect(result.tasks.map((t) => t.title)).toEqual(['Call Dana', 'Update pricing']);
    expect(result.tasks[0]).toMatchObject({ effort: 'M', priority: 'normal', links: [] });
    expect(result.tasks[0]).not.toHaveProperty('due');
    expect(result.tasks[0]).not.toHaveProperty('duplicateOf');
    expect(result.tasks[1]).toMatchObject({ effort: 'L', duplicateOf: 'task_1' });
  });

  it('retries without JSON mode when the server does not support it, and remembers', async () => {
    const { fetchFn, calls } = fakeServer([{ status: 400, body: JSON.stringify({ error: { message: "'response_format' is not supported" } }) }, good, good]);
    const agent = new LlmAgent({ baseUrl: 'http://x/v1', model: 'm', fetch: fetchFn });
    await agent.extractTasks(extraction);
    await agent.extractTasks(extraction);
    expect(calls.map((c) => 'response_format' in c.body)).toEqual([true, false, false]);
  });

  it('matches completions and clamps what the model says', async () => {
    const reply = JSON.stringify({
      matches: [
        { task_id: 'task_1', event_id: 'evt_1', confidence: '1.7', rationale: 'The PR is the task.' },
        { task_id: 'task_9', event_id: 'evt_1', confidence: 0.9, rationale: 'unknown task' },
      ],
    });
    const { fetchFn } = fakeServer([reply]);
    const result = await new LlmAgent({ baseUrl: 'http://x/v1', model: 'm', fetch: fetchFn }).matchCompletions(match);
    expect(result.matches).toEqual([{ taskId: 'task_1', eventId: 'evt_1', confidence: 1, rationale: 'The PR is the task.' }]);
  });

  it('fails clearly when the reply is not JSON at all', async () => {
    const { fetchFn } = fakeServer(['I would be happy to help with that!']);
    await expect(new LlmAgent({ baseUrl: 'http://x/v1', model: 'm', fetch: fetchFn }).extractTasks(extraction)).rejects.toThrow(/did not answer with JSON/);
  });
});

describe('thinking models', () => {
  const agent = (fetchFn: typeof fetch) => new LlmAgent({ baseUrl: 'https://api.moonshot.ai/v1', apiKey: 'sk-test', model: 'kimi-k2.6', fetch: fetchFn });
  const cutOff = (content = '') => ({ choice: { index: 0, finish_reason: 'length', message: { role: 'assistant', content, reasoning_content: 'Let me work through the note line by line...' } } });

  it('sends nothing but the model, the messages and JSON mode, because some models pin their sampling settings', async () => {
    const { fetchFn, calls } = fakeServer([good]);
    await agent(fetchFn).extractTasks(extraction);
    expect(Object.keys(calls[0]!.body).sort()).toEqual(['messages', 'model', 'response_format', 'stream']);
  });

  it('reads the answer and leaves the reasoning that comes with it alone', async () => {
    const reply = {
      choice: {
        index: 0,
        finish_reason: 'stop',
        message: { role: 'assistant', content: good, reasoning_content: 'Maybe the answer is {"tasks": []} but let me check again.' },
      },
    };
    const { fetchFn } = fakeServer([reply]);
    const result = await agent(fetchFn).extractTasks(extraction);
    expect(result.tasks.map((t) => t.title)).toEqual(['Send the signed contract']);
  });

  it('asks again with room when a reply is cut off before the answer, and remembers', async () => {
    const { fetchFn, calls } = fakeServer([cutOff(), good, good]);
    const llm = agent(fetchFn);
    expect((await llm.extractTasks(extraction)).tasks).toHaveLength(1);
    await llm.extractTasks(extraction);
    expect(calls.map((c) => c.body.max_tokens)).toEqual([undefined, 16384, 16384]);
  });

  it('also retries when the answer itself was cut off half way', async () => {
    const { fetchFn, calls } = fakeServer([cutOff('{"summary": "Found one", "tasks": [{"title": "Send the sig'), good]);
    const result = await agent(fetchFn).extractTasks(extraction);
    expect(result.tasks).toHaveLength(1);
    expect(calls).toHaveLength(2);
  });

  it('says so plainly when even that is not enough, and only tries twice', async () => {
    const { fetchFn, calls } = fakeServer([cutOff(), cutOff()]);
    const error = await agent(fetchFn)
      .extractTasks(extraction)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmTruncatedError);
    expect(explainLlmError(error, 'https://api.moonshot.ai/v1')).toMatch(/^The model ran out of room before it finished answering/);
    expect(calls).toHaveLength(2);
  });

  it('does not ask again for an answer that was finished but is not JSON', async () => {
    const { fetchFn, calls } = fakeServer([{ choice: { index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'Here is a summary in prose.' } } }]);
    await expect(agent(fetchFn).extractTasks(extraction)).rejects.toBeInstanceOf(LlmFormatError);
    expect(calls).toHaveLength(1);
  });

  it('treats an empty finished answer as unreadable, not as cut off', async () => {
    const { fetchFn } = fakeServer([{ choice: { index: 0, finish_reason: 'stop', message: { role: 'assistant', content: '' } } }]);
    await expect(agent(fetchFn).extractTasks(extraction)).rejects.toBeInstanceOf(LlmFormatError);
  });

  it('answers the connection test even when a model replies with something longer than OK', async () => {
    const { fetchFn } = fakeServer(['OK.']);
    const result = await agent(fetchFn).test();
    expect(result.reply).toBe('OK.');
  });
});

describe('extractJson', () => {
  it('finds the first object in prose', () => {
    expect(extractJson('Answer: {"a": 1} done')).toEqual({ a: 1 });
  });
});

describe('explainLlmError', () => {
  const base = 'http://localhost:11434/v1';
  it('names the usual mistakes in plain words', () => {
    expect(explainLlmError(new LlmHttpError(401, ''), base)).toMatch(/rejected the API key/);
    expect(explainLlmError(new LlmHttpError(404, ''), base)).toMatch(/base URL and the model name/);
    expect(explainLlmError(new LlmHttpError(500, ''), base)).toMatch(/\(500\)/);
    expect(explainLlmError(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }), base)).toBe('Nothing is listening at localhost:11434. Is the server running?');
    expect(explainLlmError(Object.assign(new Error('t'), { name: 'TimeoutError' }), base)).toMatch(/too long/);
  });
});
