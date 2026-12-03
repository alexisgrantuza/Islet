import type { ExternalEvent } from '../types';
import { extractLinks, githubReference, linkKey } from './text';
import type { MatchableTask } from './types';

function taskLinks(task: MatchableTask): string[] {
  return [...task.links, ...extractLinks(`${task.title} ${task.details ?? ''}`)];
}

/** Independent of agent confidence. Only one open task tied to one GitHub item can be auto-completed. */
export function completionEvidence(event: ExternalEvent, task: MatchableTask, openTasks: MatchableTask[]) {
  const links = taskLinks(task);
  if (event.kind === 'meeting_ended') {
    const url = event.url && linkKey(event.url);
    return url && links.some((link) => linkKey(link) === url) ? 'meeting-link' : 'text';
  }

  const urlRef = event.url ? githubReference(event.url) : undefined;
  const repo = event.repo?.toLowerCase() ?? urlRef?.repo;
  const number = event.number?.toString() ?? urlRef?.number;
  if (urlRef && (urlRef.repo !== repo || urlRef.number !== number || urlRef.kind !== event.kind)) return 'conflict';

  const refs = links.map(githubReference).filter((ref) => ref !== undefined);
  const matches = refs.filter((ref) => (!repo || ref.repo === repo) && (!number || ref.number === number));
  if (refs.length && !matches.length) return 'conflict';
  if (matches.some((ref) => ref.kind && ref.kind !== event.kind)) return 'conflict';

  const text = `${task.title} ${task.details ?? ''}`;
  const numbers = new Set(Array.from(text.matchAll(/(?:^|[^\w/])#(\d+)\b/g), (m) => m[1]!));
  if (matches.length && repo && number) {
    if (refs.length !== matches.length || [...numbers].some((n) => n !== number)) return 'multiple-links';
    const key = linkKey(`${repo}#${number}`);
    const shared = openTasks.some((other) => other.id !== task.id && taskLinks(other).some((link) => linkKey(link) === key));
    return shared ? 'multiple-tasks' : 'exact';
  }
  if (number && matches.length) return 'number';
  if (number && numbers.size) return numbers.has(number) ? 'number' : 'conflict';
  return 'text';
}
