import type { ExternalEvent } from '@islet/core';
import { IntegrationError } from './types';
import type { Integration, PollContext } from './types';

interface SearchItem {
  number: number;
  title: string;
  html_url: string;
  closed_at: string | null;
  repository_url: string;
  pull_request?: { merged_at: string | null };
}

const LOGIN = /^[A-Za-z0-9-]{1,39}$/;

/** Watches the authenticated user's pull requests and issues through the GitHub search API. */
export class GitHubIntegration implements Integration {
  readonly id = 'github' as const;
  login: string | undefined;

  constructor(
    private readonly token: string,
    private readonly http: typeof fetch = fetch,
    private readonly baseUrl = 'https://api.github.com',
  ) {}

  async poll({ since, signal }: PollContext): Promise<ExternalEvent[]> {
    const login = (this.login ??= await this.fetchLogin(signal));
    const day = since.toISOString().slice(0, 10);
    const [merged, closed] = await Promise.all([
      this.search(`is:pr is:merged author:${login} merged:>=${day}`, signal),
      this.search(`is:issue is:closed assignee:${login} closed:>=${day}`, signal),
    ]);

    const events: ExternalEvent[] = [];
    for (const item of merged) {
      const at = item.pull_request?.merged_at ?? item.closed_at;
      if (at && Date.parse(at) > since.getTime()) events.push(toEvent(item, 'pr_merged', 'merged', at));
    }
    for (const item of closed) {
      if (item.closed_at && Date.parse(item.closed_at) > since.getTime()) events.push(toEvent(item, 'issue_closed', 'closed', item.closed_at));
    }
    return events;
  }

  private async fetchLogin(signal: AbortSignal): Promise<string> {
    const user = await this.get<{ login?: unknown }>('/user', signal);
    if (typeof user.login !== 'string' || !LOGIN.test(user.login)) throw new IntegrationError('GitHub did not say who this token belongs to.');
    return user.login;
  }

  private async search(query: string, signal: AbortSignal): Promise<SearchItem[]> {
    const params = new URLSearchParams({ q: query, sort: 'updated', order: 'desc', per_page: '30' });
    const body = await this.get<{ items?: SearchItem[] }>(`/search/issues?${params}`, signal);
    return Array.isArray(body.items) ? body.items : [];
  }

  private async get<T>(path: string, signal: AbortSignal): Promise<T> {
    const response = await this.http(`${this.baseUrl}${path}`, {
      signal,
      headers: {
        authorization: `Bearer ${this.token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'islet',
      },
    });
    if (response.status === 401) throw new IntegrationError('GitHub rejected the token. Create a new one and save it again.');
    if (response.status === 403 || response.status === 429) {
      const limited = response.headers.get('x-ratelimit-remaining') === '0' || response.status === 429;
      throw new IntegrationError(limited ? 'GitHub rate limit reached. Trying again later.' : 'This token is not allowed to read pull requests and issues.');
    }
    if (!response.ok) throw new IntegrationError(`GitHub returned ${response.status}.`);
    return (await response.json()) as T;
  }
}

function toEvent(item: SearchItem, kind: ExternalEvent['kind'], verb: string, at: string): ExternalEvent {
  const repo = item.repository_url.replace(/^.*\/repos\//, '');
  return {
    id: `github:${repo}#${item.number}:${verb}`,
    source: 'github',
    kind,
    title: item.title,
    at: new Date(at).toISOString(),
    url: item.html_url,
    repo,
    number: item.number,
  };
}
