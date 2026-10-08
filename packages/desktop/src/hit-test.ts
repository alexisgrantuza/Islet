/**
 * Whether the island's window should catch the mouse.
 *
 * The window is a transparent rectangle bigger than the island, and it lets every click through except over the island
 * itself. The page used to switch that on when the pointer moved over the island, but a file being dragged from another
 * app sends the page no pointer events at all, and the operating system will not offer a drop to a window that is letting
 * clicks through. So the main process watches the cursor itself and checks it against the areas the page says it is
 * drawn in, a little generously, which also means the window is already catching the mouse by the time a file arrives.
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

const MAX_REGIONS = 8;

/** The page reports its own regions, so treat them as untrusted: keep a few well-formed rectangles, clipped to the window. */
export function sanitizeRects(input: unknown, bounds: { width: number; height: number }): Rect[] {
  if (!Array.isArray(input)) return [];
  const out: Rect[] = [];
  for (const raw of input.slice(0, MAX_REGIONS)) {
    if (!raw || typeof raw !== 'object') continue;
    const { x, y, w, h } = raw as Record<string, unknown>;
    if (![x, y, w, h].every((n) => typeof n === 'number' && Number.isFinite(n))) continue;
    const x0 = Math.min(bounds.width, Math.max(0, x as number));
    const y0 = Math.min(bounds.height, Math.max(0, y as number));
    const x1 = Math.min(bounds.width, Math.max(0, (x as number) + (w as number)));
    const y1 = Math.min(bounds.height, Math.max(0, (y as number) + (h as number)));
    if (x1 - x0 > 0 && y1 - y0 > 0) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  return out;
}

export function pointInRects(point: Point, rects: readonly Rect[]): boolean {
  return rects.some((r) => point.x >= r.x && point.x <= r.x + r.w && point.y >= r.y && point.y <= r.y + r.h);
}

/** True when clicks should pass through to whatever is underneath. */
export function shouldIgnore(args: { cursor: Point | null; rects: readonly Rect[]; wantsMouse: boolean }): boolean {
  if (args.wantsMouse) return false;
  return !(args.cursor && pointInRects(args.cursor, args.rects));
}
