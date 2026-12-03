const STOPWORDS = new Set([
  'a', 'an', 'the', 'to', 'of', 'for', 'and', 'or', 'with', 'on', 'in', 'at', 'by', 'from', 'is', 'are', 'be',
  'this', 'that', 'my', 'our', 'your', 'it', 'its', 'as', 'into', 'up', 'out', 'about', 'all', 'via', 'per',
  'vs', 're', 'new', 'we', 'i', 'you', 'then', 'also', 'so', 'if',
]);

// Verbs that say what kind of work it is but not which work it is.
const GENERIC = new Set([
  'fix', 'update', 'add', 'review', 'send', 'check', 'make', 'do', 'get', 'set', 'create', 'finish', 'complete',
  'work', 'task', 'item', 'please', 'need', 'follow', 'ship', 'merge', 'close', 'open',
]);

const SYNONYMS: Record<string, string> = {
  call: 'meeting',
  meet: 'meeting',
  meeting: 'meeting',
  sync: 'meeting',
  standup: 'meeting',
  catchup: 'meeting',
  chat: 'meeting',
  huddle: 'meeting',
  interview: 'meeting',
  bug: 'bug',
  defect: 'bug',
  issue: 'bug',
  error: 'bug',
  crash: 'bug',
  release: 'release',
  deploy: 'release',
  launch: 'release',
  publish: 'release',
};

export function stem(word: string): string {
  let s = word;
  if (s.length > 5 && /(ing|ed)$/.test(s)) {
    s = s.replace(/(ing|ed)$/, '');
    if (/([^aeioul])\1$/.test(s)) s = s.slice(0, -1);
  } else if (s.length > 4 && s.endsWith('ies')) {
    s = `${s.slice(0, -3)}y`;
  } else if (s.length > 4 && /(sses|xes|ches|shes)$/.test(s)) {
    s = s.slice(0, -2);
  } else if (s.length > 3 && s.endsWith('s') && !/(ss|us|is)$/.test(s)) {
    s = s.slice(0, -1);
  }
  if (s.length > 4 && s.endsWith('e')) s = s.slice(0, -1);
  return s;
}

/** Content words of a phrase, stemmed and with domain synonyms folded together. */
export function contentTokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (!raw || STOPWORDS.has(raw)) continue;
    if (raw.length < 2 && !/\d/.test(raw)) continue;
    const folded = SYNONYMS[raw] ?? SYNONYMS[stem(raw)] ?? stem(raw);
    if (GENERIC.has(raw) || GENERIC.has(folded)) continue;
    out.add(folded);
  }
  return out;
}

export function similarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  if (inter === 0) return 0;
  const overlap = inter / Math.min(a.size, b.size);
  const jaccard = inter / (a.size + b.size - inter);
  return 0.7 * overlap + 0.3 * jaccard;
}

export function sharedTokens(a: Set<string>, b: Set<string>): string[] {
  return [...a].filter((t) => b.has(t));
}

const URL_RE = /https?:\/\/[^\s<>()[\]"']+/gi;
const GH_REF_RE = /\b([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#(\d+)\b/g;

export function extractLinks(text: string): string[] {
  const links = new Set<string>();
  // A URL path and fragment can look like owner/repo#123 even on an unrelated website.
  const plainText = text.replace(URL_RE, (url) => {
    links.add(url.replace(/[.,;:!?]+$/, ''));
    return ' ';
  });
  for (const m of plainText.matchAll(GH_REF_RE)) links.add(`${m[1]}#${m[2]}`);
  return [...links];
}

const GH_URL_RE = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+)\/(pull|issues)\/(\d+)(?=[/?#]|$)/i;
const GH_SHORT_RE = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#(\d+)$/;

export function githubReference(link: string) {
  const url = GH_URL_RE.exec(link);
  if (url) {
    const kind = url[2]!.toLowerCase() === 'pull' ? 'pr_merged' : 'issue_closed';
    return { repo: url[1]!.toLowerCase(), number: url[3]!, kind };
  }
  const short = GH_SHORT_RE.exec(link);
  if (short) return { repo: short[1]!.toLowerCase(), number: short[2]!, kind: undefined };
}

/** Canonical identity for a link so a PR URL and `owner/repo#12` compare equal. */
export function linkKey(link: string): string {
  const ref = githubReference(link);
  if (ref) return `gh:${ref.repo}#${ref.number}`;
  return link.trim().toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '');
}

export function capitalize(s: string): string {
  return s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1);
}

export function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function normalizeTitle(s: string): string {
  return [...contentTokens(s)].sort().join(' ');
}
