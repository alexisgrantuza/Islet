import { describe, expect, it } from 'vitest';
import { GitHubIntegration } from '../src/integrations/github';
import { IntegrationError } from '../src/integrations/types';

interface Call {
  url: URL;
  headers: Record<string, string>;
}

function fakeGitHub(options: { login?: string; merged?: unknown[]; closed?: unknown[]; status?: number; headers?: Record<string, string> } = {}) {
  const calls: Call[] = [];
  const http = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url, headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>)) });
    if (options.status && options.status !== 200) return new Response('{}', { status: options.status, headers: options.headers });
    if (url.pathname === '/user') return Response.json({ login: options.login ?? 'octocat' });
    const q = url.searchParams.get('q') ?? '';
    return Response.json({ items: q.includes('is:pr') ? (options.merged ?? []) : (options.closed ?? []) });
  }) as typeof fetch;
  return { http, calls };
}

const item = (number: number, title: string, at: string, extra: object = {}) => ({
  number,
  title,
  html_url: `https://github.com/acme/web/pull/${number}`,
  closed_at: at,
  repository_url: 'https://api.github.com/repos/acme/web',
  ...extra,
});

const ctx = (since = '2026-10-07T08:00:00Z') => ({ since: new Date(since), now: new Date('2026-10-07T10:00:00Z'), signal: new AbortController().signal });

describe('GitHubIntegration', () => {
  it('reports merged pull requests and closed issues that happened after the cut-off', async () => {
    const { http, calls } = fakeGitHub({
      merged: [
        item(142, 'Fix login redirect loop', '2026-10-07T09:30:00Z', { pull_request: { merged_at: '2026-10-07T09:30:00Z' } }),
        item(120, 'Old merge', '2026-10-07T07:00:00Z', { pull_request: { merged_at: '2026-10-07T07:00:00Z' } }),
        item(121, 'Closed without merging', '2026-10-07T09:00:00Z', { pull_request: { merged_at: null }, closed_at: null }),
      ],
      closed: [item(77, 'Crash on startup', '2026-10-07T09:45:00Z', { html_url: 'https://github.com/acme/web/issues/77' })],
    });
    const events = await new GitHubIntegration('ghp_secret', http).poll(ctx());

    expect(events).toEqual([
      {
        id: 'github:acme/web#142:merged',
        source: 'github',
        kind: 'pr_merged',
        title: 'Fix login redirect loop',
        at: '2026-10-07T09:30:00.000Z',
        url: 'https://github.com/acme/web/pull/142',
        repo: 'acme/web',
        number: 142,
      },
      {
        id: 'github:acme/web#77:closed',
        source: 'github',
        kind: 'issue_closed',
        title: 'Crash on startup',
        at: '2026-10-07T09:45:00.000Z',
        url: 'https://github.com/acme/web/issues/77',
        repo: 'acme/web',
        number: 77,
      },
    ]);

    const searches = calls.filter((c) => c.url.pathname === '/search/issues').map((c) => c.url.searchParams.get('q'));
    expect(searches).toEqual(['is:pr is:merged author:octocat merged:>=2026-10-07', 'is:issue is:closed assignee:octocat closed:>=2026-10-07']);
  });

  it('authenticates every request and identifies itself', async () => {
    const { http, calls } = fakeGitHub();
    await new GitHubIntegration('ghp_secret', http).poll(ctx());
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect(c.headers.authorization).toBe('Bearer ghp_secret');
      expect(c.headers['x-github-api-version']).toBe('2022-11-28');
      expect(c.headers['user-agent']).toBe('islet');
    }
  });

  it('looks the user up once', async () => {
    const { http, calls } = fakeGitHub();
    const github = new GitHubIntegration('t', http);
    await github.poll(ctx());
    await github.poll(ctx());
    expect(calls.filter((c) => c.url.pathname === '/user')).toHaveLength(1);
    expect(github.login).toBe('octocat');
  });

  it('refuses a login that could alter the search query', async () => {
    const { http } = fakeGitHub({ login: 'evil is:private OR' });
    await expect(new GitHubIntegration('t', http).poll(ctx())).rejects.toThrow(IntegrationError);
  });

  it.each([
    [401, {}, /rejected the token/],
    [403, { 'x-ratelimit-remaining': '0' }, /rate limit/],
    [429, {}, /rate limit/],
    [403, {}, /not allowed/],
    [500, {}, /returned 500/],
  ])('explains HTTP %i in plain words', async (status, headers, message) => {
    const { http } = fakeGitHub({ status, headers });
    await expect(new GitHubIntegration('t', http).poll(ctx())).rejects.toThrow(message);
  });
});
