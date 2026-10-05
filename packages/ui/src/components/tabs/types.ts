import type { Snapshot } from '@islet/core';
import type { IsletClient } from '../../client';

export interface TabProps {
  snapshot: Snapshot;
  client: IsletClient;
  report: (error: unknown) => void;
}
