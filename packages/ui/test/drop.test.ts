import { describe, expect, it } from 'vitest';
import { arcPoint, followOffset, gapeFor, lookVector, probeDrag, resultLine, stepProgress, ticksBetween, titleFromName, validateFile } from '../src/drop';

const file = (type: string) => ({ kind: 'file', type });

describe('probeDrag', () => {
  it('ignores drags that carry no files', () => {
    expect(probeDrag(['text/plain', 'text/uri-list'], [{ kind: 'string', type: 'text/plain' }]).files).toBe(false);
    expect(probeDrag(undefined, undefined).files).toBe(false);
  });

  it('knows a file is coming and whether it can be read', () => {
    expect(probeDrag(['Files'], [file('text/markdown')])).toEqual({ files: true, count: 1, readable: true });
    expect(probeDrag(['Files'], [file('')])).toEqual({ files: true, count: 1, readable: true });
    expect(probeDrag(['Files'], [file('application/json')]).readable).toBe(true);
    expect(probeDrag(['Files'], [file('image/png')]).readable).toBe(false);
    expect(probeDrag(['Files'], [file('application/pdf')]).readable).toBe(false);
  });

  it('counts the files and is happy if any of them is readable', () => {
    expect(probeDrag(['Files'], [file('image/png'), file('text/plain')])).toEqual({ files: true, count: 2, readable: true });
  });

  it('copes with a browser that hides the items', () => {
    expect(probeDrag(['Files'], undefined)).toEqual({ files: true, count: 1, readable: true });
  });
});

describe('validateFile', () => {
  it('accepts text files by extension or by type', () => {
    expect(validateFile({ name: 'notes.md', size: 400, type: '' })).toEqual({ ok: true });
    expect(validateFile({ name: 'NOTES.TXT', size: 400, type: 'text/plain' })).toEqual({ ok: true });
    expect(validateFile({ name: 'export', size: 400, type: 'text/csv' })).toEqual({ ok: true });
  });

  it('says what is wrong in plain words', () => {
    expect(validateFile({ name: 'big.txt', size: 2_000_000, type: 'text/plain' })).toMatchObject({ ok: false, reason: expect.stringContaining('over 1 MB') });
    expect(validateFile({ name: 'photo.png', size: 400, type: 'image/png' })).toMatchObject({ ok: false, reason: expect.stringContaining('text files') });
    expect(validateFile({ name: 'empty.txt', size: 0, type: 'text/plain' })).toMatchObject({ ok: false, reason: 'That file is empty.' });
  });
});

describe('titleFromName', () => {
  it('turns file names into note titles', () => {
    expect(titleFromName('Product sync.md')).toBe('Product sync');
    expect(titleFromName('budget_notes-v2.txt')).toBe('budget notes v2');
    expect(titleFromName('.md')).toBe('Dropped note');
    expect(titleFromName(`${'a'.repeat(120)}.txt`)).toHaveLength(80);
  });
});

describe('following the cursor', () => {
  it('slides toward the cursor and stops at the edge of the card', () => {
    expect(followOffset(700, 640, 120)).toBe(60);
    expect(followOffset(100, 640, 120)).toBe(-120);
    expect(followOffset(640, 640, 120)).toBe(0);
  });

  it('looks toward the cursor, never past full', () => {
    expect(lookVector(0, 0)).toEqual({ x: 0, y: 0 });
    expect(lookVector(1000, -1000)).toEqual({ x: 1, y: -1 });
    expect(lookVector(110, 75)).toEqual({ x: 0.5, y: 0.5 });
  });

  it('opens wider the closer the file is', () => {
    expect(gapeFor(0)).toBe(1);
    expect(gapeFor(1000)).toBeCloseTo(0.12);
    expect(gapeFor(150)).toBeGreaterThan(gapeFor(250));
    expect(gapeFor(250)).toBeGreaterThan(gapeFor(350));
  });
});

describe('the progress bar', () => {
  const run = (seconds: number, finished = false, start = 0) => {
    let p = start;
    for (let t = 0; t < seconds; t += 1 / 60) p = stepProgress(p, 1 / 60, finished);
    return p;
  };

  it('rushes early, slows down, and never reaches the end by itself', () => {
    expect(run(1)).toBeGreaterThan(0.6);
    expect(run(1)).toBeLessThan(0.9);
    expect(run(30)).toBeLessThanOrEqual(0.9);
    expect(run(30)).toBeGreaterThan(0.89);
  });

  it('runs out to the end once the work is done', () => {
    expect(run(0.4, true, 0.5)).toBe(1);
    expect(run(0.1, true, 0.5)).toBeLessThan(1);
  });

  it('counts the ten-percent marks passed', () => {
    expect(ticksBetween(0, 0.05)).toBe(0);
    expect(ticksBetween(0.05, 0.31)).toBe(3);
    expect(ticksBetween(0.5, 0.5)).toBe(0);
    expect(ticksBetween(0.95, 1)).toBe(1);
    expect(ticksBetween(0.9, 0.4)).toBe(0);
  });
});

describe('arcPoint', () => {
  it('starts at the drop, ends at the mouth, and bows upward in between', () => {
    const from = { x: 100, y: 300 };
    const to = { x: 400, y: 120 };
    expect(arcPoint(from, to, 0)).toEqual(from);
    expect(arcPoint(from, to, 1)).toEqual(to);
    const mid = arcPoint(from, to, 0.5);
    expect(mid.y).toBeLessThan(Math.min(from.y, to.y) + (Math.abs(from.y - to.y) / 2));
  });
});

describe('resultLine', () => {
  it('says how many tasks were found', () => {
    expect(resultLine(1, 0)).toBe('1 task found');
    expect(resultLine(10, 0)).toBe('10 tasks found');
  });

  it('mentions the repeats that were left out', () => {
    expect(resultLine(2, 3)).toBe('2 tasks found, 3 already there');
  });

  it('does not call a note empty when all of it was already on the list', () => {
    expect(resultLine(0, 10)).toBe('Nothing new: all 10 are already on your list');
    expect(resultLine(0, 1)).toBe('Nothing new: that one is already on your list');
  });

  it('only says there is nothing in it when there really is nothing', () => {
    expect(resultLine(0, 0)).toBe('No tasks in that one');
  });
});
