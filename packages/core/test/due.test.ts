import { describe, expect, it } from 'vitest';
import { parseDue } from '../src/agent/due';

const SUN = new Date('2026-10-04T10:00:00Z'); // Sunday
const SUN_EVENING = new Date('2026-10-04T18:00:00Z');
const SUN_AFTERNOON = new Date('2026-10-04T16:00:00Z');
const WED = new Date('2026-10-07T12:00:00Z'); // Wednesday

function due(text: string, now = SUN, tz = 'UTC') {
  return parseDue(text, now, tz);
}

describe('parseDue: weekdays and clock times', () => {
  it('reads "by Friday" and strips the phrase', () => {
    expect(due('Send proposal to Dana by Friday')).toEqual({ due: '2026-10-09', rest: 'Send proposal to Dana' });
  });

  it('combines a weekday with a clock time', () => {
    expect(due('Send proposal to Dana by Friday 3pm')).toEqual({ due: '2026-10-09T15:00', rest: 'Send proposal to Dana' });
    expect(due('Call Dana tomorrow at 3:30pm')).toEqual({ due: '2026-10-05T15:30', rest: 'Call Dana' });
  });

  it('handles parenthesised deadlines', () => {
    expect(due('Fix bug (due Friday)')).toEqual({ due: '2026-10-09', rest: 'Fix bug' });
  });

  it('treats a bare clock time as today, or tomorrow once it has passed', () => {
    expect(due('Meet at 3pm')).toEqual({ due: '2026-10-04T15:00', rest: 'Meet' });
    expect(due('Meet at 3pm', SUN_AFTERNOON)).toEqual({ due: '2026-10-05T15:00', rest: 'Meet' });
    expect(due('Call at noon')).toEqual({ due: '2026-10-04T12:00', rest: 'Call' });
    expect(due('Standup 10:30')).toEqual({ due: '2026-10-04T10:30', rest: 'Standup' });
  });

  it('needs a preposition before abbreviated weekdays', () => {
    expect(due('Ping team on sat')).toEqual({ due: '2026-10-10', rest: 'Ping team' });
    expect(due('We sat down and talked').due).toBeUndefined();
  });

  it('resolves this/next relative to a Monday-based week', () => {
    expect(due('Review deck Friday', WED).due).toBe('2026-10-09');
    expect(due('Review deck next Friday', WED).due).toBe('2026-10-16');
    expect(due('Review deck next Monday', WED).due).toBe('2026-10-12');
    expect(due('Do it next week', WED).due).toBe('2026-10-16');
    expect(due('Do it this week', WED).due).toBe('2026-10-09');
  });

  it('keeps today when the weekday is today', () => {
    expect(due('Ship it Sunday').due).toBe('2026-10-04');
  });
});

describe('parseDue: relative phrases', () => {
  it('reads today, tonight and tomorrow in several spellings', () => {
    expect(due('Draft the brief today')).toEqual({ due: '2026-10-04', rest: 'Draft the brief' });
    expect(due('Call mom tonight').due).toBe('2026-10-04');
    expect(due('Email Sam tmrw').due).toBe('2026-10-05');
  });

  it('reads offsets in days, hours and minutes', () => {
    expect(due('Pay invoice in 3 days')).toEqual({ due: '2026-10-07', rest: 'Pay invoice' });
    expect(due('Stretch in 2 hours')).toEqual({ due: '2026-10-04T12:00', rest: 'Stretch' });
    expect(due('Check oven in 15 minutes').due).toBe('2026-10-04T10:15');
    expect(due('Follow up in two weeks').due).toBe('2026-10-18');
  });

  it('reads end-of-day, end-of-week and end-of-month shorthands', () => {
    expect(due('Reply to Sam EOD')).toEqual({ due: '2026-10-04T17:00', rest: 'Reply to Sam' });
    expect(due('Plan Q4 roadmap end of week')).toEqual({ due: '2026-10-09T17:00', rest: 'Plan Q4 roadmap' });
    expect(due('Close the books by end of month').due).toBe('2026-10-31');
    expect(due('Call Bob this month').due).toBe('2026-10-31');
  });

  it('collapses an end-of-day deadline that has already passed to the plain date', () => {
    expect(due('Reply to Sam EOD', SUN_EVENING).due).toBe('2026-10-04');
  });

  it('merges EOD with an explicit day in either order', () => {
    expect(due('Finish slides EOD Friday')).toEqual({ due: '2026-10-09T17:00', rest: 'Finish slides' });
    expect(due('Finish slides Friday EOD')).toEqual({ due: '2026-10-09T17:00', rest: 'Finish slides' });
  });
});

describe('parseDue: calendar dates', () => {
  it('reads month names in both orders and with ordinals', () => {
    expect(due('Submit report by Oct 12')).toEqual({ due: '2026-10-12', rest: 'Submit report' });
    expect(due('Submit report on 12 October 2026').due).toBe('2026-10-12');
    expect(due('Book venue by October 20th').due).toBe('2026-10-20');
    expect(due('Book venue by 3rd of November').due).toBe('2026-11-03');
  });

  it('reads ISO dates and ISO timestamps', () => {
    expect(due('Ship it by 2026-10-20')).toEqual({ due: '2026-10-20', rest: 'Ship it' });
    expect(due('Ship on 2026-10-12T15:00')).toEqual({ due: '2026-10-12T15:00', rest: 'Ship' });
  });

  it('keeps a recently passed date in this year but rolls an old one forward', () => {
    expect(due('Renew by Sep 20').due).toBe('2026-09-20');
    expect(due('Renew by Jun 1').due).toBe('2027-06-01');
  });

  it('rejects impossible dates', () => {
    expect(due('Pay by Feb 30').due).toBeUndefined();
    expect(due('Pay by 2026-02-30').due).toBeUndefined();
  });
});

describe('parseDue: things that are not deadlines', () => {
  it.each([
    'Review notes from Monday',
    "Check last Friday's report",
    "Update today's report",
    'Release notes due 5/10',
    'May I send the report',
    'Lunch with the team',
    'Plan every Monday',
  ])('leaves "%s" alone', (text) => {
    expect(due(text)).toEqual({ rest: text });
  });
});

describe('parseDue: "the 15th" and "the end of the week"', () => {
  // Sunday 4 Oct 2026.
  it('reads a bare day of the month as the next time it comes round', () => {
    expect(due('Pay rent by the 15th')).toEqual({ due: '2026-10-15', rest: 'Pay rent' });
    expect(due('Ship it before the 28th')).toEqual({ due: '2026-10-28', rest: 'Ship it' });
    expect(due('Call on the 4th')).toEqual({ due: '2026-10-04', rest: 'Call' });
  });

  it('rolls over to the next month when that day has gone by, and over the new year', () => {
    expect(due('Pay rent by the 2nd')).toEqual({ due: '2026-11-02', rest: 'Pay rent' });
    expect(parseDue('Renew by the 3rd', new Date('2026-12-20T10:00:00Z'), 'UTC').due).toBe('2027-01-03');
  });

  it('skips a day that month does not have', () => {
    expect(parseDue('Close the books by the 31st', new Date('2026-11-10T10:00:00Z'), 'UTC').due).toBeUndefined();
  });

  it('leaves a day with its month to the month patterns', () => {
    expect(due('Launch on the 28th of October')).toEqual({ due: '2026-10-28', rest: 'Launch' });
  });

  it('takes "the" with the end of the week, day or month, so no "before the" is left behind', () => {
    expect(due('Review the copy before the end of the week').rest).toBe('Review the copy');
    expect(due('Send the report by the end of the day').rest).toBe('Send the report');
    expect(due('Close the books by the end of the month').rest).toBe('Close the books');
  });
});

describe('parseDue: time zones', () => {
  it('uses the user local day, not UTC', () => {
    const now = new Date('2026-10-04T02:00:00Z'); // 7pm Saturday in Los Angeles
    expect(due('Call Dana tomorrow', now, 'America/Los_Angeles').due).toBe('2026-10-04');
    expect(due('Call Dana at 9pm', now, 'America/Los_Angeles').due).toBe('2026-10-03T21:00');
  });
});
