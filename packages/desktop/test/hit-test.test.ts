import { describe, expect, it } from 'vitest';
import { pointInRects, sanitizeRects, shouldIgnore } from '../src/hit-test';

const window = { width: 640, height: 660 };

describe('sanitizeRects', () => {
  it('keeps well-formed rectangles and clips them to the window', () => {
    expect(sanitizeRects([{ x: 100, y: 0, w: 200, h: 60 }], window)).toEqual([{ x: 100, y: 0, w: 200, h: 60 }]);
    expect(sanitizeRects([{ x: -50, y: -10, w: 200, h: 100 }], window)).toEqual([{ x: 0, y: 0, w: 150, h: 90 }]);
    expect(sanitizeRects([{ x: 600, y: 640, w: 200, h: 200 }], window)).toEqual([{ x: 600, y: 640, w: 40, h: 20 }]);
  });

  it('drops anything that is not a rectangle inside the window', () => {
    expect(sanitizeRects('no', window)).toEqual([]);
    expect(sanitizeRects(null, window)).toEqual([]);
    expect(sanitizeRects([null, 3, { x: 'a', y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: Infinity, h: 1 }, { x: 0, y: 0, w: NaN, h: 1 }], window)).toEqual([]);
    expect(sanitizeRects([{ x: 700, y: 0, w: 50, h: 50 }, { x: 10, y: 10, w: 0, h: 20 }, { x: 10, y: 10, w: -5, h: 20 }], window)).toEqual([]);
  });

  it('keeps only the first few', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ x: i, y: 0, w: 5, h: 5 }));
    expect(sanitizeRects(many, window)).toHaveLength(8);
  });
});

describe('pointInRects', () => {
  const rects = [
    { x: 100, y: 0, w: 200, h: 60 },
    { x: 20, y: 20, w: 40, h: 40 },
  ];
  it('is true on and inside either rectangle', () => {
    expect(pointInRects({ x: 150, y: 30 }, rects)).toBe(true);
    expect(pointInRects({ x: 40, y: 40 }, rects)).toBe(true);
    expect(pointInRects({ x: 100, y: 0 }, rects)).toBe(true);
    expect(pointInRects({ x: 300, y: 60 }, rects)).toBe(true);
  });
  it('is false anywhere else', () => {
    expect(pointInRects({ x: 301, y: 30 }, rects)).toBe(false);
    expect(pointInRects({ x: 150, y: 61 }, rects)).toBe(false);
    expect(pointInRects({ x: 70, y: 30 }, rects)).toBe(false);
    expect(pointInRects({ x: 150, y: 30 }, [])).toBe(false);
  });
});

describe('shouldIgnore', () => {
  const rects = [{ x: 100, y: 0, w: 200, h: 60 }];
  it('lets clicks through when the cursor is elsewhere', () => {
    expect(shouldIgnore({ cursor: { x: 5, y: 500 }, rects, wantsMouse: false })).toBe(true);
    expect(shouldIgnore({ cursor: null, rects, wantsMouse: false })).toBe(true);
  });
  it('catches the mouse near the island, so a file being dragged there can find the window', () => {
    expect(shouldIgnore({ cursor: { x: 150, y: 30 }, rects, wantsMouse: false })).toBe(false);
  });
  it('catches the mouse whenever the page asks, wherever the cursor is', () => {
    expect(shouldIgnore({ cursor: { x: 5, y: 500 }, rects, wantsMouse: true })).toBe(false);
    expect(shouldIgnore({ cursor: null, rects: [], wantsMouse: true })).toBe(false);
  });
});
