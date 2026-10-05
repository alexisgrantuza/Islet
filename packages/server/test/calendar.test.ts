import { describe, expect, it } from 'vitest';
import { CalendarIntegration, meetingsEndedBetween } from '../src/integrations/calendar';
import { IntegrationError } from '../src/integrations/types';

const header = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//test//EN\r\n';
const wrap = (...parts: string[]) => `${header}${parts.join('')}END:VCALENDAR\r\n`;
const vevent = (lines: string[]) => `BEGIN:VEVENT\r\nDTSTAMP:20261001T000000Z\r\n${lines.join('\r\n')}\r\nEND:VEVENT\r\n`;

const FEED = wrap(
  vevent([
    'UID:one-off@test',
    'DTSTART:20261007T080000Z',
    'DTEND:20261007T090000Z',
    'SUMMARY:Sync with Dana',
    'DESCRIPTION:Agenda https://meet.google.com/abc-defg-hij',
    'ATTENDEE;CN=Dana:mailto:dana@example.com',
    'ATTENDEE;CN=Me:mailto:me@example.com',
  ]),
  vevent(['UID:standup@test', 'DTSTART:20260928T090000Z', 'DTEND:20260928T091500Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'SUMMARY:Daily standup']),
  vevent(['UID:standup@test', 'RECURRENCE-ID:20261008T090000Z', 'DTSTART:20261008T090000Z', 'DTEND:20261008T091500Z', 'STATUS:CANCELLED', 'SUMMARY:Daily standup']),
  vevent(['UID:standup@test', 'RECURRENCE-ID:20261009T090000Z', 'DTSTART:20261009T140000Z', 'DTEND:20261009T141500Z', 'SUMMARY:Daily standup (moved)']),
  vevent(['UID:holiday@test', 'DTSTART;VALUE=DATE:20261007', 'DTEND;VALUE=DATE:20261008', 'SUMMARY:Public holiday']),
  vevent(['UID:later@test', 'DTSTART:20261007T150000Z', 'DTEND:20261007T160000Z', 'SUMMARY:Later meeting']),
);

const d = (iso: string) => new Date(iso);
const titles = (events: { title: string }[]) => events.map((e) => e.title);

describe('meetingsEndedBetween', () => {
  it('finds meetings that finished inside the window, including expanded recurring ones', () => {
    const events = meetingsEndedBetween(FEED, d('2026-10-07T07:30:00Z'), d('2026-10-07T09:20:00Z'));
    expect(events.map((e) => [e.id, e.title])).toEqual([
      ['gcal:one-off@test:2026-10-07T09:00:00.000Z', 'Sync with Dana'],
      ['gcal:standup@test:2026-10-07T09:15:00.000Z', 'Daily standup'],
    ]);
    expect(events[0]).toMatchObject({ source: 'gcal', kind: 'meeting_ended', attendees: 2, url: 'https://meet.google.com/abc-defg-hij' });
  });

  it('ignores all-day events, future meetings and ones still in progress', () => {
    const events = meetingsEndedBetween(FEED, d('2026-10-07T00:00:00Z'), d('2026-10-07T14:00:00Z'));
    expect(titles(events)).not.toContain('Public holiday');
    expect(titles(events)).not.toContain('Later meeting');
    expect(meetingsEndedBetween(FEED, d('2026-10-07T08:30:00Z'), d('2026-10-07T08:45:00Z'))).toEqual([]);
  });

  it('skips cancelled instances of a recurring event', () => {
    expect(meetingsEndedBetween(FEED, d('2026-10-08T08:30:00Z'), d('2026-10-08T09:30:00Z'))).toEqual([]);
  });

  it('follows an instance that was moved to another time', () => {
    expect(titles(meetingsEndedBetween(FEED, d('2026-10-09T08:30:00Z'), d('2026-10-09T09:30:00Z')))).toEqual([]);
    expect(titles(meetingsEndedBetween(FEED, d('2026-10-09T14:00:00Z'), d('2026-10-09T14:30:00Z')))).toEqual(['Daily standup (moved)']);
  });

  it('reports a meeting once, however many times the window overlaps it', () => {
    const a = meetingsEndedBetween(FEED, d('2026-10-07T07:30:00Z'), d('2026-10-07T09:20:00Z'));
    const b = meetingsEndedBetween(FEED, d('2026-10-07T08:50:00Z'), d('2026-10-07T09:30:00Z'));
    const ids = new Set([...a, ...b].map((e) => e.id));
    expect(ids.size).toBe(2);
  });

  it('understands events written in a named time zone', () => {
    const ny = wrap(
      `BEGIN:VTIMEZONE\r\nTZID:America/New_York\r\nBEGIN:DAYLIGHT\r\nTZOFFSETFROM:-0500\r\nTZOFFSETTO:-0400\r\nTZNAME:EDT\r\nDTSTART:19700308T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU\r\nEND:DAYLIGHT\r\nBEGIN:STANDARD\r\nTZOFFSETFROM:-0400\r\nTZOFFSETTO:-0500\r\nTZNAME:EST\r\nDTSTART:19701101T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\n`,
      vevent(['UID:ny@test', 'DTSTART;TZID=America/New_York:20261007T100000', 'DTEND;TZID=America/New_York:20261007T110000', 'SUMMARY:New York review']),
    );
    const events = meetingsEndedBetween(ny, d('2026-10-07T14:30:00Z'), d('2026-10-07T15:30:00Z'));
    expect(events.map((e) => e.at)).toEqual(['2026-10-07T15:00:00.000Z']);
  });

  it('gives untitled meetings a name and rejects non-calendar text', () => {
    const untitled = wrap(vevent(['UID:x@test', 'DTSTART:20261007T080000Z', 'DTEND:20261007T090000Z']));
    expect(titles(meetingsEndedBetween(untitled, d('2026-10-07T07:00:00Z'), d('2026-10-07T10:00:00Z')))).toEqual(['Meeting']);
    expect(() => meetingsEndedBetween('this is not a calendar', d('2026-10-07T07:00:00Z'), d('2026-10-07T10:00:00Z'))).toThrow(IntegrationError);
  });
});

describe('CalendarIntegration download', () => {
  const ctx = { since: d('2026-10-07T07:30:00Z'), now: d('2026-10-07T09:20:00Z'), signal: new AbortController().signal };
  const serve = (response: Response | (() => Response)) => (async () => (typeof response === 'function' ? response() : response)) as unknown as typeof fetch;

  it('reads a feed over https', async () => {
    const events = await new CalendarIntegration('https://cal.example.com/x.ics', serve(new Response(FEED))).poll(ctx);
    expect(events).toHaveLength(2);
  });

  it('explains a dead address, a server error, a wrong kind of page, and an oversized feed', async () => {
    await expect(new CalendarIntegration('https://c/x', serve(new Response('', { status: 404 }))).poll(ctx)).rejects.toThrow(/no longer works/);
    await expect(new CalendarIntegration('https://c/x', serve(new Response('', { status: 503 }))).poll(ctx)).rejects.toThrow(/returned 503/);
    await expect(new CalendarIntegration('https://c/x', serve(new Response('<html>sign in</html>'))).poll(ctx)).rejects.toThrow(/did not return a calendar/);
    const huge = new Response('x', { headers: { 'content-length': String(50 * 1024 * 1024) } });
    await expect(new CalendarIntegration('https://c/x', serve(huge)).poll(ctx)).rejects.toThrow(/too large/);
  });
});
