export { createService } from './service';
export type { Service, ServiceOptions } from './service';
export { ConfigStore, ConfigError, DEFAULT_MODEL, normalizeIcalUrl } from './config';
export { FileStorage } from './store';
export { ClaudeAgent, explainClaudeError, ClaudeRefusalError } from './agents/claude';
export { GitHubIntegration } from './integrations/github';
export { CalendarIntegration, meetingsEndedBetween } from './integrations/calendar';
export { Poller } from './poller';
