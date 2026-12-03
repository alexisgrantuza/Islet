import type { IslandNotification, Snapshot } from '@islet/core';

const MAX_QUEUED = 20;

/** Holds notifications waiting for the island: highest priority first, oldest first within a priority. */
export class NotificationQueue {
  private items: IslandNotification[] = [];

  push(n: IslandNotification): void {
    if (n.dedupeKey) this.items = this.items.filter((i) => i.dedupeKey !== n.dedupeKey);
    let index = this.items.length;
    while (index > 0 && this.items[index - 1]!.priority < n.priority) index--;
    this.items.splice(index, 0, n);
    if (this.items.length > MAX_QUEUED) this.items.length = MAX_QUEUED;
  }

  /** Removes and returns the next notification that is still worth showing. */
  next(isOutdated: (n: IslandNotification) => boolean): IslandNotification | undefined {
    while (this.items.length > 0) {
      const n = this.items.shift()!;
      if (!isOutdated(n)) return n;
    }
    return undefined;
  }

  get size(): number {
    return this.items.length;
  }

  clearRoutine(): void {
    this.items = this.items.filter((item) => item.priority === 3);
  }
}

/** A queued prompt about something that has since been resolved elsewhere should be skipped. */
export function isStale(n: IslandNotification, snapshot: Snapshot | null): boolean {
  if (!snapshot) return false;
  const { taskId, proposalId } = n.ref ?? {};
  switch (n.kind) {
    case 'focus-ended':
      return snapshot.state.focus.current?.id !== n.ref?.sessionId || snapshot.state.focus.current?.status !== 'completed';
    case 'completion-proposal':
      return !snapshot.state.proposals.some((p) => p.id === proposalId && p.status === 'pending');
    case 'deadline':
    case 'overdue':
      return !snapshot.state.tasks.some((t) => t.id === taskId && t.status === 'open');
    default:
      return false;
  }
}
