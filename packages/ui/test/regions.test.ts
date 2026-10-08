import { describe, expect, it } from 'vitest';
import { REGION_MARGIN, regionsFor } from '../src/regions';
import type { RegionInput } from '../src/regions';

const base: RegionInput = { viewportWidth: 640, top: 0, mode: 'collapsed', slot: 'pill', width: 188, height: 40, away: false };
const contains = (rects: ReturnType<typeof regionsFor>, x: number, y: number) => rects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);

describe('regionsFor', () => {
  it('covers the pill and a margin around it, and nothing else', () => {
    const rects = regionsFor(base);
    expect(rects).toEqual([{ x: 320 - 94 - REGION_MARGIN, y: 0, w: 188 + REGION_MARGIN * 2, h: 40 + REGION_MARGIN }]);
    expect(contains(rects, 320, 20)).toBe(true);
    expect(contains(rects, 320 + 94 + REGION_MARGIN - 1, 30)).toBe(true);
    expect(contains(rects, 320 + 94 + REGION_MARGIN + 5, 30)).toBe(false);
    expect(contains(rects, 320, 40 + REGION_MARGIN + 5)).toBe(false);
    expect(contains(rects, 100, 300)).toBe(false);
  });

  it('follows the island as it grows', () => {
    const panel = regionsFor({ ...base, mode: 'panel', slot: 'dock', width: 444, height: 596 });
    expect(contains(panel, 320 + 200, 500)).toBe(true);
    const card = regionsFor({ ...base, mode: 'drop', slot: 'drop', width: 360, height: 130 });
    expect(contains(card, 320 + 170, 120)).toBe(true);
    expect(contains(card, 320 + 170, 130 + REGION_MARGIN + 6)).toBe(false);
  });

  it('includes the mascot while it stands beside a message', () => {
    const rects = regionsFor({ ...base, mode: 'notify', slot: 'side', width: 352, height: 92 });
    expect(rects).toHaveLength(2);
    expect(contains(rects, 320 - 176 - 48, 46)).toBe(true);
  });

  it('shrinks to a tab along the top edge when the island has slid away', () => {
    const rects = regionsFor({ ...base, away: true });
    expect(rects).toEqual([{ x: 210, y: 0, w: 220, h: 22 }]);
    expect(contains(rects, 320, 12)).toBe(true);
    expect(contains(rects, 320, 40)).toBe(false);
  });

  it('leaves room for the gap above the island on Windows', () => {
    const [island] = regionsFor({ ...base, top: 8 });
    expect(island!.y).toBe(0);
    expect(island!.h).toBe(8 + 40 + REGION_MARGIN);
  });
});
