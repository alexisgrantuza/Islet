import { describe, expect, it } from 'vitest';
import {
  addDays,
  dayKey,
  diffDays,
  dueToEpoch,
  formatDue,
  isValidDue,
  isValidTimeZone,
  localParts,
  weekdayOf,
  zonedTimeToEpoch,
} from '../src/time';

describe('dayKey', () => {
  const instant = new Date('2026-10-05T03:30:00Z');

  it('uses the requested time zone to decide the calendar day', () => {
    expect(dayKey(instant, 'UTC')).toBe('2026-10-05');
    expect(dayKey(instant, 'America/Los_Angeles')).toBe('2026-10-04');
    expect(dayKey(instant, 'Asia/Tokyo')).toBe('2026-10-05');
  });

  it('reports local parts including the weekday', () => {
    const p = localParts(new Date('2026-10-04T12:00:00Z'), 'UTC');
    expect(p).toMatchObject({ year: 2026, month: 10, day: 4, hour: 12, minute: 0, weekday: 0 });
  });

  it('never reports hour 24 at local midnight', () => {
    expect(localParts(new Date('2026-10-05T00:00:00Z'), 'UTC').hour).toBe(0);
  });
});

describe('day arithmetic', () => {
  it('rolls over month, year and leap day boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-10-04', 0)).toBe('2026-10-04');
  });

  it('computes signed day differences', () => {
    expect(diffDays('2026-10-04', '2026-10-09')).toBe(5);
    expect(diffDays('2026-10-09', '2026-10-04')).toBe(-5);
    expect(diffDays('2026-12-30', '2027-01-02')).toBe(3);
  });

  it('finds the weekday of a day key', () => {
    expect(weekdayOf('2026-10-04')).toBe(0);
    expect(weekdayOf('2026-10-09')).toBe(5);
  });
});

describe('zonedTimeToEpoch', () => {
  it('applies the daylight saving offset in effect on that date', () => {
    expect(new Date(zonedTimeToEpoch(2026, 10, 4, 15, 0, 'America/New_York')).toISOString()).toBe('2026-10-04T19:00:00.000Z');
    expect(new Date(zonedTimeToEpoch(2026, 11, 2, 15, 0, 'America/New_York')).toISOString()).toBe('2026-11-02T20:00:00.000Z');
    expect(new Date(zonedTimeToEpoch(2026, 10, 4, 12, 0, 'Europe/Berlin')).toISOString()).toBe('2026-10-04T10:00:00.000Z');
  });

  it('round-trips through localParts', () => {
    const epoch = zonedTimeToEpoch(2026, 3, 9, 9, 30, 'America/New_York');
    expect(localParts(epoch, 'America/New_York')).toMatchObject({ year: 2026, month: 3, day: 9, hour: 9, minute: 30 });
  });
});

describe('due values', () => {
  it('treats a date-only due as the end of that local day', () => {
    const epoch = dueToEpoch('2026-10-04', 'America/New_York');
    expect(new Date(epoch).toISOString()).toBe('2026-10-05T03:59:59.999Z');
  });

  it('treats a timed due as the exact wall-clock instant', () => {
    expect(new Date(dueToEpoch('2026-10-04T09:30', 'UTC')).toISOString()).toBe('2026-10-04T09:30:00.000Z');
  });

  it('validates formats and calendar dates', () => {
    expect(isValidDue('2026-10-04')).toBe(true);
    expect(isValidDue('2026-10-04T09:30')).toBe(true);
    expect(isValidDue('2026-02-30')).toBe(false);
    expect(isValidDue('2026-10-04T24:00')).toBe(false);
    expect(isValidDue('tomorrow')).toBe(false);
  });

  it('formats labels relative to today', () => {
    const now = new Date('2026-10-04T12:00:00Z');
    expect(formatDue('2026-10-04', now, 'UTC')).toBe('Today');
    expect(formatDue('2026-10-05T15:00', now, 'UTC')).toBe('Tomorrow 3:00 PM');
    expect(formatDue('2026-10-09', now, 'UTC')).toBe('Friday');
    expect(formatDue('2026-10-11', now, 'UTC')).toBe('Oct 11');
    expect(formatDue('2026-10-03', now, 'UTC')).toBe('Yesterday');
  });

  it('formats noon and midnight on a 12-hour clock', () => {
    const now = new Date('2026-10-04T12:00:00Z');
    expect(formatDue('2026-10-04T12:00', now, 'UTC')).toBe('Today 12:00 PM');
    expect(formatDue('2026-10-04T00:05', now, 'UTC')).toBe('Today 12:05 AM');
  });
});

describe('isValidTimeZone', () => {
  it('accepts IANA names and rejects junk', () => {
    expect(isValidTimeZone('Europe/Paris')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });
});
