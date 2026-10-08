/** Pure rules and arithmetic for dragging a file onto the island. Nothing here touches the page. */

export const MAX_FILE_BYTES = 1_000_000;
const TEXT_NAME = /\.(txt|md|markdown|text|csv|log)$/i;
const TEXT_APPLICATION = new Set(['application/json', 'application/x-ndjson', 'application/yaml', 'application/x-yaml', 'application/xml']);

export interface DragProbe {
  /** The drag carries files at all (as opposed to text or a link from another page). */
  files: boolean;
  count: number;
  /** False when the type is already known not to be text. Names are not visible until the drop. */
  readable: boolean;
}

interface ItemLike {
  kind: string;
  type: string;
}

/** What can be told about a drag before it lands. Browsers hide file names until the drop, but the type is visible. */
export function probeDrag(types: readonly string[] | undefined, items: ArrayLike<ItemLike> | undefined): DragProbe {
  const files = Boolean(types && Array.from(types).includes('Files'));
  if (!files) return { files: false, count: 0, readable: false };
  const list = items ? Array.from(items).filter((item) => item.kind === 'file') : [];
  const count = Math.max(1, list.length);
  const readable = list.length === 0 || list.some((item) => looksReadable(item.type));
  return { files, count, readable };
}

/** An unknown type (empty) gets the benefit of the doubt; the name is checked at the drop. */
export function looksReadable(type: string): boolean {
  if (!type) return true;
  return type.startsWith('text/') || TEXT_APPLICATION.has(type);
}

export type FileVerdict = { ok: true } | { ok: false; reason: string };

export function validateFile(file: { name: string; size: number; type: string }): FileVerdict {
  if (file.size > MAX_FILE_BYTES) return { ok: false, reason: 'That file is over 1 MB. Paste the relevant part instead.' };
  if (!TEXT_NAME.test(file.name) && !file.type.startsWith('text/')) {
    return { ok: false, reason: 'I can only read text files (.txt or .md) for now. For other formats, paste the text.' };
  }
  if (file.size === 0) return { ok: false, reason: 'That file is empty.' };
  return { ok: true };
}

/** "Product sync.md" becomes "Product sync"; separators become spaces. */
export function titleFromName(name: string): string {
  const base = name
    .replace(/\.[A-Za-z0-9]{1,8}$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (base || 'Dropped note').slice(0, 80);
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** How far the mascot slides toward the cursor, kept inside the card. */
export function followOffset(cursorX: number, centerX: number, limit: number): number {
  return clamp(cursorX - centerX, -limit, limit);
}

/** Where the eyes point, each axis from -1 to 1. */
export function lookVector(dx: number, dy: number): { x: number; y: number } {
  return { x: clamp(dx / 220, -1, 1), y: clamp(dy / 150, -1, 1) };
}

/** How wide the mouth opens: a hint of a gape from far away, all the way open when the file is close. */
export function gapeFor(distance: number): number {
  const near = 70;
  const far = 380;
  const t = clamp((far - distance) / (far - near), 0, 1);
  const eased = t * t * (3 - 2 * t);
  return 0.12 + 0.88 * eased;
}

/**
 * The progress bar while the real work runs. It rushes toward 90 % and then creeps, so it never looks stuck and never
 * claims to be done early. Once the work has finished it runs out to 100 % in a third of a second.
 */
export function stepProgress(progress: number, dtSeconds: number, finished: boolean): number {
  if (finished) return Math.min(1, progress + dtSeconds * 3);
  const target = 0.9;
  const rate = progress < 0.6 ? 1.6 : 0.35;
  return Math.min(target, progress + (target - progress) * (1 - Math.exp(-rate * dtSeconds)) + dtSeconds * 0.004);
}

/** The line shown once a note has been read. A note whose tasks are all already on the list found nothing new, not nothing. */
export function resultLine(found: number, duplicates: number): string {
  const word = (n: number) => `${n} task${n === 1 ? '' : 's'}`;
  if (found > 0) return duplicates > 0 ? `${word(found)} found, ${duplicates} already there` : `${word(found)} found`;
  if (duplicates > 0) return duplicates === 1 ? 'Nothing new: that one is already on your list' : `Nothing new: all ${duplicates} are already on your list`;
  return 'No tasks in that one';
}

/** How many of the ten-percent marks were crossed between two readings. */
export function ticksBetween(from: number, to: number): number {
  return Math.max(0, Math.min(10, Math.floor(to * 10)) - Math.min(10, Math.floor(from * 10)));
}

/** A quadratic curve from the drop point to the mouth that bows upward, so the file arcs in instead of sliding. */
export function arcPoint(from: { x: number; y: number }, to: { x: number; y: number }, t: number): { x: number; y: number } {
  const lift = Math.min(90, Math.hypot(to.x - from.x, to.y - from.y) * 0.35);
  const control = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - lift };
  const u = 1 - t;
  return {
    x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
    y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
  };
}
