import type { Effort, ExternalEvent, Priority } from '../types';
import { parseDue } from './due';
import {
  capitalize,
  contentTokens,
  extractLinks,
  linkKey,
  normalizeTitle,
  sharedTokens,
  similarity,
  truncate,
} from './text';
import type {
  Agent,
  CompletionMatch,
  ExtractedTask,
  ExtractionInput,
  ExtractionResult,
  MatchableTask,
  MatchInput,
  MatchResult,
} from './types';

const ACTION_VERBS = new Set(
  (
    'send email call ping message text schedule book reserve prepare prep draft write review finish complete submit ' +
    'update fix ship deploy release merge create build design implement test check confirm share publish post upload ' +
    'download pay invoice renew cancel order buy clean organize organise plan research investigate add remove delete ' +
    'refactor migrate document record present sync align ask remind introduce hire onboard file sign print fill ' +
    'register apply read watch study practice learn try make take bring get find handle run triage close open escalate ' +
    'approve verify validate reply respond answer collect gather compile summarize summarise outline brainstorm edit ' +
    'proofread polish rewrite revise translate tag label rename move copy archive backup restore install configure ' +
    'enable disable monitor follow set reach look pick sign catch figure wrap sort hand roll touch circle loop ' +
    'discuss decide choose define list map set contact notify tell inform forward attach rebase revert bump cut ' +
    'launch kick coordinate assign delegate negotiate sketch mock wireframe calculate estimate track log ' +
    'reconcile audit refine finalize finalise sanitize deliver demo'
  ).split(' '),
);

const MULTI_WORD_VERBS = [
  'follow up', 'follow-up', 'set up', 'reach out', 'look into', 'pick up', 'back up', 'sign up', 'check in',
  'catch up', 'figure out', 'write up', 'clean up', 'wrap up', 'sort out', 'hand off', 'roll out',
  'touch base', 'circle back', 'loop in',
];

const NOT_AN_OWNER = new Set([
  'please', 'remember', 'need', 'needs', "don't", 'dont', 'make', "let's", 'lets', 'todo', 'action', 'next', 'follow',
  'also', 'then', 'and', 'but', 'we', 'you', 'they', 'it', 'this', 'that', 'the', 'maybe', 'note', 'notes', 'idea',
  'decision', 'decisions', 'agenda', 'attendees', 'summary', 'status', 'update', 'question', 'questions', 'risk',
  'risks', 'blocker', 'blockers', 'goal', 'goals', 'topic', 'topics', 'deadline', 'budget', 'priority', 'owner',
  // Time words, urgency words and the small talk that starts a sentence are not people either.
  'someday', 'eventually', 'later', 'soon', 'today', 'tomorrow', 'tonight', 'monday', 'tuesday', 'wednesday', 'thursday',
  'friday', 'saturday', 'sunday', 'urgent', 'asap', 'important', 'optional', 'tentative', 'thanks', 'thank', 'hi', 'hello',
  'hey', 'dear', 'ok', 'okay', 'yes', 'sure', 'sorry', 'regards', 'cheers', 'however', 'therefore', 'meanwhile',
  'otherwise', 'instead', 'additionally', 'firstly', 'secondly', 'lastly', 'finally', 'first', 'second', 'third', 'anyway',
  'btw', 'fyi', 'present', 'absent', 'attending', 'participants', 'from', 'subject', 'date', 'location',
]);

/** "Monday: send the deck" says when, not who. */
const TIME_LABELS = new Set(['today', 'tomorrow', 'tonight', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']);

/** "Present: Maya, Dana, Leo" is a line of a meeting header, whatever its first word could also mean. */
const LABEL_WORDS = new Set([
  'present', 'attendees', 'attending', 'absent', 'participants', 'agenda', 'date', 'time', 'location', 'venue', 'subject',
  'notes', 'summary', 'status', 'context', 'background', 'owner', 'owners', 'decisions', 'discussion', 'topic', 'topics',
  'risks', 'blockers', 'goals', 'links', 'resources', 'from', 'to', 'cc', 'bcc', 're', 'sent',
]);

const COMMITMENT_LEAD =
  /^(?:(?:i|we|you)(?:'ll|'ve got to| will| need to| have to| should| must| want to| plan to| gotta| ought to)|need to|needs to|have to|must|should|remember to|don't forget to|dont forget to|make sure(?: to| we| you| i)?|let's|lets|please|todo)\b\s*/i;

// "Could you update the status page?" is a request, and a request is a task.
const REQUEST_LEAD = /^(?:(?:could|can|would|will) you(?: please| kindly)?|would you mind|could someone|can someone)\s+/i;
// "Tom, please confirm the results": the person being asked is the owner.
const VOCATIVE_RE = /^([A-Z][a-z]{1,20}),\s+(?:(?:please|kindly)\s+|(?:could|can|would|will) you(?: please| kindly)?\s+)?(.+)$/;
// Labels such as "Someday:" or "ASAP -" in front of a task say how it matters, and are not part of its title.
const LEAD_LABEL = /^(?:someday|maybe|eventually|optional|urgent|asap|important|fyi|later)\s*[:\-–—]\s*/i;
// In an email, "I'll ..." is what the sender will do, not something for the person reading it.
const SENDER_COMMITMENT = /^(?:i'll|i will|i'm going to|i am going to|i can)\b/i;
// What is left once the date is taken out: "..., quick one, ASAP", "..., see acme/web#142".
const TRAILING_FLAGS = /(?:[,;]\s*|\s+)(?:asap|urgent(?:ly)?|quick one|quick|top priority|high priority|no rush)(?:\s*[,;]?\s*(?:asap|urgent(?:ly)?|quick one|quick|top priority|high priority|no rush))*\s*[.!]*$/i;
const TRAILING_LINK_REF = /[,;]?\s*\(?\b(?:see|per|ref|via)\s+(?:[\w.-]+\/[\w.-]+#\d+|#\d+)\)?[.]?$/i;
const NOUNISH_CONTINUATION =
  /^(?:review|update|plan|test|check|call|order|release|draft|report|demo|sync|design|build|launch|meeting|discussion|read|watch|record|file|log|post|map|list|run|set)\s+(?:of|on|for|from|about|regarding|results?|status|summary|notes?|was|were|is|are|went|has|have|had|will be|looks?|shows?)\b/i;

// "Budget is approved", "Call with Dana went great": a verb-looking noun starting a statement.
const STATEMENT_AFTER_VERB =
  /^\S+\s+(?:(?:is|are|was|were|has|have|had|will|would|can|could|may|might|did|does|went|got|looks?|seems?|shows?)\b|[a-z]+ed\s+(?:for|at|to|by|on|in|with)\b|(?:of|on|for|from|about|regarding|with|in|at)\b.*\b(?:was|were|went|had|got|did|looks?|looked|seems?|is|are)\b)/i;

const ACTION_SECTION =
  /^\s*(?:#{1,6}\s*)?(?:\*\*|__)?\s*(?:action items?|actions?|to-?dos?|to do|next steps?|follow[- ]?ups?|tasks?|decisions? (?:&|and) actions?|takeaways)\b[\w &/'()-]{0,30}[:*_]*\s*$/i;
const PRIORITY_MARKER = /\s*\((?:urgent|asap|critical|high priority|low priority|p[0-4])\)\s*/gi;
const FILLER_LEAD = /^(?:also|then|and|just|probably|really|actually|definitely|finally|still|maybe)\s+/i;
const HEADING = /^\s*#{1,6}\s+\S/;
const BULLET = /^\s*(?:[-*+•–]|\d{1,3}[.)])\s+(.*\S.*)$/;
const CHECKBOX_OPEN = /^\s*(?:(?:[-*+•]|\d{1,3}[.)])\s*)?\[\s?\]\s*(.*\S.*)$/;
const CHECKBOX_DONE = /^\s*(?:(?:[-*+•]|\d{1,3}[.)])\s*)?\[[xX✓✔]\]/;
const EXPLICIT_PREFIX = /^\s*(?:(?:[-*+•]|\d{1,3}[.)])\s+)?(?:todo|to-do|to do|action(?: item)?|follow[- ]?up|task|next step)\s*[:\-–—]\s*(.*\S.*)$/i;
const OWNER_RE = /^(@[\w.-]+|[A-Z][a-z]{1,20}(?: [A-Z][a-z]{1,20})?)\s*(?::|-|–|—|\bto\b|\bwill\b|\bshould\b|\bmust\b|\bneeds to\b|\bis going to\b)\s*(.+)$/;

const SMALL_EFFORT = /\b(quick|quickly|small|tiny|minor|brief|short|simple|easy|ping|nudge|reply|respond|confirm|remind|rsvp|forward|approve|sign|ack|acknowledge|thank|text|dm|few minutes|\d+\s*min(?:ute)?s?)\b/i;
const LARGE_EFFORT = /\b(build|implement|develop|migrate|migration|refactor|redesign|rewrite|overhaul|launch|research|investigate|audit|prototype|architecture|roadmap|strategy|end[- ]to[- ]end|half a day|half[- ]day|full day|whole day|all day|few days|\d+\s+days?|multi[- ]day|big one|big task)\b/i;
const HIGH_PRIORITY = /\b(urgent(?:ly)?|asap|critical|blocker|blocking|top priority|high priority|p0|p1|immediately)\b|!{2,}/i;
const LOW_PRIORITY = /\b(low priority|nice to have|nice-to-have|someday|maybe|eventually|optional|if time|when possible|p3|p4)\b/i;

const MAX_TASKS_PER_NOTE = 50;
const MAX_TITLE = 100;

function startsWithActionVerb(text: string): boolean {
  const t = text.trim().toLowerCase();
  const first = t.split(/[^a-z']+/)[0] ?? '';
  if (ACTION_VERBS.has(first)) return true;
  return MULTI_WORD_VERBS.some((v) => t === v || t.startsWith(`${v} `));
}

function stripMarkdown(s: string): string {
  return s
    .replace(/\*\*|__|`/g, '')
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function shortenUrls(s: string): string {
  return s.replace(/https?:\/\/[^\s<>()[\]"']+/gi, (url) => {
    const clean = url.replace(/[.,;:!?]+$/, '');
    const gh = /github\.com\/([^/]+)\/([^/]+)\/(?:pull|issues)\/(\d+)/i.exec(clean);
    if (gh) return `${gh[1]}/${gh[2]}#${gh[3]}${url.slice(clean.length)}`;
    try {
      return `${new URL(clean).hostname.replace(/^www\./, '')}${url.slice(clean.length)}`;
    } catch {
      return url;
    }
  });
}

function isLabelLine(text: string): boolean {
  const label = /^([A-Za-z][A-Za-z ]{0,20}):\s/.exec(text)?.[1]?.trim().toLowerCase();
  return label !== undefined && LABEL_WORDS.has(label);
}

function splitOwner(text: string): { owner?: string; rest: string } {
  const m = OWNER_RE.exec(text);
  if (m) {
    const owner = m[1]!;
    const rest = m[2]!.trim();
    const plausible = !NOT_AN_OWNER.has(owner.toLowerCase()) && !ACTION_VERBS.has(owner.toLowerCase());
    if (plausible && (startsWithActionVerb(rest) || COMMITMENT_LEAD.test(rest))) return { owner: owner.replace(/^@/, ''), rest };
    // The label moves to the end, where the date reader will find it.
    if (TIME_LABELS.has(owner.toLowerCase()) && (startsWithActionVerb(rest) || COMMITMENT_LEAD.test(rest))) return { rest: `${rest} ${owner}` };
  }
  const v = VOCATIVE_RE.exec(text);
  if (v) {
    const name = v[1]!;
    const rest = v[2]!.trim();
    if (!NOT_AN_OWNER.has(name.toLowerCase()) && !ACTION_VERBS.has(name.toLowerCase()) && startsWithActionVerb(rest)) return { owner: name, rest };
  }
  return { rest: text };
}

function looksLikeAction(text: string): boolean {
  const stripped = stripMarkdown(text);
  if (stripped.split(/\s+/).length < 2 || isLabelLine(stripped)) return false;
  const request = REQUEST_LEAD.exec(stripped);
  if (request && startsWithActionVerb(stripped.slice(request[0].length))) return true;
  if (stripped.endsWith('?')) return false;
  if (COMMITMENT_LEAD.test(stripped)) return true;
  const split = splitOwner(stripped);
  if (split.owner) return true;
  const body = split.rest;
  if (!startsWithActionVerb(body)) return false;
  return !NOUNISH_CONTINUATION.test(body) && !STATEMENT_AFTER_VERB.test(body);
}

function inferEffort(title: string, context = ''): Effort {
  const hint = `${title} ${context}`;
  const small = SMALL_EFFORT.test(hint);
  const large = LARGE_EFFORT.test(hint);
  if (large && !small) return 'L';
  if (small && !large && title.split(/\s+/).length <= 10) return 'S';
  return 'M';
}

function inferPriority(text: string): Priority {
  if (HIGH_PRIORITY.test(text)) return 'high';
  if (LOW_PRIORITY.test(text)) return 'low';
  return 'normal';
}

function splitSentences(line: string): string[] {
  return line
    .split(/(?<=[.!?])(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|vs|Inc|Ltd|Co|No|approx|e\.g|i\.e)\.)\s+(?=[A-Z@])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

interface Candidate {
  raw: string;
  strong: boolean;
}

function collectCandidates(text: string): Candidate[] {
  const out: Candidate[] = [];
  let inActionSection = false;

  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!line.trim()) continue;

    if (CHECKBOX_DONE.test(line)) continue;

    if (ACTION_SECTION.test(line) && !BULLET.test(line) && !EXPLICIT_PREFIX.test(line)) {
      inActionSection = true;
      continue;
    }

    const open = CHECKBOX_OPEN.exec(line);
    if (open) {
      out.push({ raw: open[1]!, strong: true });
      continue;
    }

    const prefixed = EXPLICIT_PREFIX.exec(line);
    if (prefixed) {
      out.push({ raw: prefixed[1]!, strong: true });
      continue;
    }

    const bullet = BULLET.exec(line);
    if (bullet) {
      if (inActionSection) out.push({ raw: bullet[1]!, strong: true });
      else if (looksLikeAction(bullet[1]!)) out.push({ raw: bullet[1]!, strong: false });
      continue;
    }

    // A heading or a paragraph ends the action section.
    if (HEADING.test(line) || /:\s*$/.test(line) || !/^\s/.test(line)) inActionSection = false;

    for (const sentence of splitSentences(line)) {
      if (looksLikeAction(sentence)) out.push({ raw: sentence, strong: false });
    }
  }
  return out;
}

function buildTask(candidate: Candidate, input: ExtractionInput): ExtractedTask | undefined {
  let text = stripMarkdown(candidate.raw);
  const links = extractLinks(text);
  const priority = inferPriority(text);

  const { owner, rest } = splitOwner(text);
  text = rest
    .replace(COMMITMENT_LEAD, '')
    .replace(REQUEST_LEAD, '')
    .replace(FILLER_LEAD, '')
    .replace(LEAD_LABEL, '')
    .replace(PRIORITY_MARKER, ' ')
    .trim();
  text = shortenUrls(text);

  // A bullet often carries more than one sentence ("... by Friday. This is urgent."). The first sentence that reads as an
  // action is the task. The others are context: they can still give the deadline, and say how big or urgent it is.
  const sentences = splitSentences(text);
  const headAt = candidate.strong ? Math.max(0, sentences.findIndex((s) => looksLikeAction(s))) : 0;
  const head = sentences[headAt] ?? text;
  const context = sentences.filter((_, i) => i !== headAt).join(' ');

  let due = parseDue(head, input.now, input.timezone);
  if (!due.due && context) {
    const later = parseDue(context, input.now, input.timezone);
    if (later.due) due = { due: later.due, rest: due.rest };
  }
  const trim = (s: string) => s.replace(/[\s.;:,!?-]+$/g, '').trim();
  text = trim(trim(trim(due.rest).replace(TRAILING_LINK_REF, '')).replace(TRAILING_FLAGS, ''));
  if (text.replace(/[^\p{L}\p{N}]/gu, '').length < 3) return undefined;

  const full = capitalize(text);
  const title = truncate(full, MAX_TITLE);
  const details = [owner ? `Owner: ${owner}` : '', title !== full ? full : ''].filter(Boolean).join('\n');

  return {
    title,
    ...(details ? { details } : {}),
    ...(due.due ? { due: due.due } : {}),
    effort: inferEffort(title, `${head} ${context}`),
    priority,
    links,
  };
}

/** Parses one line typed into a quick-add box ("Call Dana tomorrow 3pm") into a task. */
export function quickTaskFromText(text: string, now: Date, timezone: string): ExtractedTask | undefined {
  return buildTask({ raw: text, strong: true }, { title: '', text, openTasks: [], now, timezone });
}

export function extractTasksHeuristic(input: ExtractionInput): ExtractedTask[] {
  const tasks: ExtractedTask[] = [];
  const seen = new Set<string>();
  const openTokens = input.openTasks.map((t) => ({ id: t.id, tokens: contentTokens(t.title) }));

  const sender = /^\s*[Ff]rom:\s*"?([A-Z][a-z]{1,20})/m.exec(input.text)?.[1];
  const email = /^\s*from:\s+\S/im.test(input.text) && /^\s*(?:to|subject):\s+\S/im.test(input.text);
  for (const candidate of collectCandidates(input.text)) {
    if (tasks.length >= MAX_TASKS_PER_NOTE) break;
    if (email && SENDER_COMMITMENT.test(stripMarkdown(candidate.raw))) continue;
    const task = buildTask(candidate, input);
    if (!task) continue;
    // "Send me the screenshots" in an email is a request to send them to whoever wrote it.
    if (sender) task.title = task.title.replace(/\b(send|give|email|ping|call|tell|show|forward|text|message) me\b/i, `$1 ${sender}`);

    const key = normalizeTitle(task.title);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const tokens = contentTokens(task.title);
    const dup = openTokens.find((o) => similarity(tokens, o.tokens) >= 0.8);
    tasks.push(dup ? { ...task, duplicateOf: dup.id } : task);
  }
  return tasks;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function eventLinkKeys(e: ExternalEvent): string[] {
  const keys: string[] = [];
  if (e.repo && e.number !== undefined) keys.push(linkKey(`${e.repo}#${e.number}`));
  if (e.url) keys.push(linkKey(e.url));
  return keys;
}

function kindNoun(e: ExternalEvent): string {
  return e.kind === 'pr_merged' ? 'PR' : e.kind === 'issue_closed' ? 'issue' : 'event';
}

export function scoreEventForTask(event: ExternalEvent, task: MatchableTask): { confidence: number; rationale: string } | undefined {
  const haystack = `${task.title} ${task.details ?? ''}`;
  const taskKeys = new Set([...task.links, ...extractLinks(haystack)].map(linkKey));
  if (eventLinkKeys(event).some((k) => taskKeys.has(k))) {
    return { confidence: 0.98, rationale: `The task links to this ${kindNoun(event)}.` };
  }

  if (event.number !== undefined && new RegExp(`(?:^|[^\\w/])#${event.number}\\b`).test(haystack)) {
    return { confidence: 0.9, rationale: `The task mentions #${event.number}.` };
  }

  const taskTokens = contentTokens(task.title);
  const eventTokens = contentTokens(event.title);
  const sim = similarity(taskTokens, eventTokens);
  if (sim === 0) return undefined;

  let confidence = 0.1 + 0.9 * sim;
  if (event.kind === 'meeting_ended') confidence += taskTokens.has('meeting') ? 0.1 : -0.15;
  if (event.kind === 'pr_merged' && /\b(fix|implement|ship|merge|pr|pull request|release|deploy|add|build|refactor|migrate|upgrade)\b/i.test(task.title)) {
    confidence += 0.05;
  }
  confidence = clamp(confidence, 0, 0.97);
  if (confidence < 0.4) return undefined;

  const shared = sharedTokens(taskTokens, eventTokens);
  return { confidence, rationale: `“${event.title}” shares ${shared.map((s) => `“${s}”`).join(', ')} with this task.` };
}

export function matchCompletionsHeuristic(input: MatchInput): CompletionMatch[] {
  const scored: CompletionMatch[] = [];
  for (const event of input.events) {
    for (const task of input.openTasks) {
      const s = scoreEventForTask(event, task);
      if (s) scored.push({ taskId: task.id, eventId: event.id, ...s });
    }
  }
  scored.sort((a, b) => b.confidence - a.confidence);

  const usedTasks = new Set<string>();
  const usedEvents = new Set<string>();
  const picked: CompletionMatch[] = [];
  for (const m of scored) {
    if (usedTasks.has(m.taskId) || usedEvents.has(m.eventId)) continue;
    usedTasks.add(m.taskId);
    usedEvents.add(m.eventId);
    picked.push(m);
  }
  return picked;
}

export class HeuristicAgent implements Agent {
  readonly name = 'offline' as const;

  async extractTasks(input: ExtractionInput): Promise<ExtractionResult> {
    return { tasks: extractTasksHeuristic(input), agent: 'offline' };
  }

  async matchCompletions(input: MatchInput): Promise<MatchResult> {
    return { matches: matchCompletionsHeuristic(input), agent: 'offline' };
  }
}
