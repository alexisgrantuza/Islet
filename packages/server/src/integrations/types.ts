import type { ExternalEvent } from '@islet/core';

export interface PollContext {
  /** Report only things that happened after this moment. */
  since: Date;
  now: Date;
  signal: AbortSignal;
}

export interface Integration {
  readonly id: 'github' | 'gcal';
  poll(context: PollContext): Promise<ExternalEvent[]>;
}

/** An expected failure with a message meant for the person using the app. */
export class IntegrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IntegrationError';
  }
}
