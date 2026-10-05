import type { ExternalEvent } from './types';

/** Short past-tense phrase for an event, e.g. "PR #142 merged" or "“Sync with Dana” ended". */
export function eventLabel(e: ExternalEvent): string {
  switch (e.kind) {
    case 'pr_merged':
      return e.number !== undefined ? `PR #${e.number} merged` : `“${e.title}” merged`;
    case 'issue_closed':
      return e.number !== undefined ? `Issue #${e.number} closed` : `“${e.title}” closed`;
    case 'meeting_ended':
      return `“${e.title}” ended`;
  }
}

export function eventNoun(e: ExternalEvent): string {
  return e.kind === 'pr_merged' ? 'pull request' : e.kind === 'issue_closed' ? 'issue' : 'meeting';
}

export function sourceLabel(source: ExternalEvent['source']): string {
  return source === 'github' ? 'GitHub' : source === 'gcal' ? 'Google Calendar' : 'Demo';
}
