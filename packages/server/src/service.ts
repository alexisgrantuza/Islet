import { randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Engine, FallbackAgent, HeuristicAgent } from '@islet/core';
import type { Agent, ConfigPatch, ConfigStatus, ExtractionInput, ExtractionResult, MatchInput, MatchResult } from '@islet/core';
import { ClaudeAgent, explainClaudeError } from './agents/claude';
import { ConfigStore } from './config';
import { startHttpServer } from './http';
import type { RunningServer } from './http';
import { CalendarIntegration } from './integrations/calendar';
import { GitHubIntegration } from './integrations/github';
import type { Integration } from './integrations/types';
import { Poller } from './poller';
import { FileStorage } from './store';

export interface ServiceOptions {
  dataDir?: string;
  /** 0 picks any free port. */
  port?: number;
  host?: string;
  /** Folder with the built interface; when omitted only the API is served. */
  uiDir?: string;
  dev?: boolean;
  token?: string;
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  clock?: () => Date;
  /** Tests turn background polling off and call `pollNow` themselves. */
  autoPoll?: boolean;
  log?: (message: string) => void;
}

export interface Service {
  readonly url: string;
  readonly port: number;
  readonly token: string;
  readonly engine: Engine;
  readonly config: ConfigStore;
  pollNow(): Promise<void>;
  stop(): Promise<void>;
}

/** Lets the engine keep one agent reference while the real agent changes with the saved settings. */
class SwitchableAgent implements Agent {
  constructor(private inner: Agent) {}
  set(next: Agent): void {
    this.inner = next;
  }
  get name() {
    return this.inner.name;
  }
  extractTasks(input: ExtractionInput): Promise<ExtractionResult> {
    return this.inner.extractTasks(input);
  }
  matchCompletions(input: MatchInput): Promise<MatchResult> {
    return this.inner.matchCompletions(input);
  }
}

export async function createService(options: ServiceOptions = {}): Promise<Service> {
  const env = options.env ?? process.env;
  const log = options.log ?? (() => {});
  const dataDir = options.dataDir ?? env.ISLET_DATA_DIR ?? join(homedir(), '.islet');
  await mkdir(dataDir, { recursive: true, mode: 0o700 });

  const config = new ConfigStore(dataDir, env);
  await config.load();

  const errors: { anthropic?: string } = {};
  let github: GitHubIntegration | undefined;
  let integrations: Integration[] = [];
  const agent = new SwitchableAgent(new HeuristicAgent());

  const engine = new Engine({
    storage: new FileStorage(join(dataDir, 'state.json')),
    agent,
    ...(options.clock ? { clock: options.clock } : {}),
    onError: (error) => log(`engine: ${error instanceof Error ? error.message : String(error)}`),
  });
  await engine.init();

  const buildAgent = (): Agent => {
    const apiKey = config.anthropicApiKey();
    if (!apiKey) return new HeuristicAgent();
    return new FallbackAgent(new ClaudeAgent({ apiKey, model: config.model() }), new HeuristicAgent(), {
      onDegrade: (error) => {
        errors.anthropic = explainClaudeError(error);
        log(`claude: ${errors.anthropic}`);
        engine.noteDegraded();
      },
      onRecover: () => {
        delete errors.anthropic;
        engine.syncAgent();
      },
    });
  };

  const buildIntegrations = (): Integration[] => {
    const list: Integration[] = [];
    const token = config.githubToken();
    github = token ? new GitHubIntegration(token, options.fetch) : undefined;
    if (github) list.push(github);
    const ical = config.icalUrl();
    if (ical) list.push(new CalendarIntegration(ical, options.fetch));
    return list;
  };

  const applyConfig = () => {
    delete errors.anthropic;
    agent.set(buildAgent());
    integrations = buildIntegrations();
    for (const id of ['github', 'gcal'] as const) {
      const configured = integrations.some((i) => i.id === id);
      const previous = engine.snapshot().state.integrations[id];
      if (previous?.configured !== configured) engine.setIntegrationStatus(id, { configured });
    }
    engine.syncAgent();
  };
  applyConfig();

  const poller = new Poller({
    engine,
    integrations: () => integrations,
    ...(options.clock ? { clock: options.clock } : {}),
    onError: (id, message) => log(`${id}: ${message}`),
  });

  const status = (): ConfigStatus => {
    const state = engine.snapshot().state.integrations;
    return config.status({
      ...(github?.login ? { githubLogin: github.login } : {}),
      errors: {
        ...(errors.anthropic ? { anthropic: errors.anthropic } : {}),
        ...(state.github?.lastError ? { github: state.github.lastError } : {}),
        ...(state.gcal?.lastError ? { calendar: state.gcal.lastError } : {}),
      },
    });
  };

  const token = options.token ?? randomBytes(24).toString('base64url');
  const running: RunningServer = await startHttpServer({
    engine,
    configStatus: status,
    updateConfig: async (patch: ConfigPatch) => {
      await config.update(patch);
      applyConfig();
      poller.reset();
    },
    pollNow: () => poller.pollNow(),
    uiDir: options.uiDir,
    token,
    dev: options.dev ?? false,
    port: options.port ?? 0,
    host: options.host ?? '127.0.0.1',
    onError: (error) => log(`http: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`),
  });

  const ticker = setInterval(() => engine.tick(), 30_000);
  ticker.unref();
  if (options.autoPoll !== false) poller.start();

  const host = options.host ?? '127.0.0.1';
  return {
    url: `http://${host}:${running.port}`,
    port: running.port,
    token,
    engine,
    config,
    pollNow: () => poller.pollNow(),
    async stop() {
      clearInterval(ticker);
      poller.stop();
      await running.close();
      await engine.flush();
    },
  };
}
