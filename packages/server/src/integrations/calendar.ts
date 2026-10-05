import ICAL from 'ical.js';
import type { ExternalEvent } from '@islet/core';
import { IntegrationError } from './types';
import type { Integration, PollContext } from './types';

const MAX_FEED_BYTES = 20 * 1024 * 1024;
const MAX_OCCURRENCES = 20_000;
const EXCEPTION_MARGIN_MS = 2 * 24 * 3_600_000;
const CONFERENCE_LINK = /https?:\/\/(?:meet\.google\.com|[\w.-]*zoom\.us|teams\.microsoft\.com)\/[^\s<>"')]+/i;

/** Watches a Google Calendar "secret address in iCal format" and reports meetings as they finish. */
export class CalendarIntegration implements Integration {
  readonly id = 'gcal' as const;

  constructor(
    private readonly url: string,
    private readonly http: typeof fetch = fetch,
  ) {}

  async poll({ since, now, signal }: PollContext): Promise<ExternalEvent[]> {
    return meetingsEndedBetween(await this.download(signal), since, now);
  }

  private async download(signal: AbortSignal): Promise<string> {
    const response = await this.http(this.url, { signal, headers: { accept: 'text/calendar, text/plain;q=0.8', 'user-agent': 'islet' } });
    if (response.status === 404 || response.status === 410) {
      throw new IntegrationError('The calendar address no longer works. Create a new secret address in Google Calendar.');
    }
    if (!response.ok) throw new IntegrationError(`The calendar service returned ${response.status}.`);
    if (Number(response.headers.get('content-length') ?? 0) > MAX_FEED_BYTES) throw new IntegrationError('The calendar feed is too large to read.');

    const reader = response.body?.getReader();
    if (!reader) throw new IntegrationError('The calendar feed was empty.');
    const decoder = new TextDecoder();
    let text = '';
    let bytes = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_FEED_BYTES) {
        await reader.cancel();
        throw new IntegrationError('The calendar feed is too large to read.');
      }
      text += decoder.decode(value, { stream: true });
    }
    if (!text.includes('BEGIN:VCALENDAR')) throw new IntegrationError('That address did not return a calendar.');
    return text;
  }
}

/** Every timed, non-cancelled meeting whose end falls in (since, until], with recurring events expanded. */
export function meetingsEndedBetween(ics: string, since: Date, until: Date): ExternalEvent[] {
  let root: InstanceType<typeof ICAL.Component>;
  try {
    root = new ICAL.Component(ICAL.parse(ics));
  } catch {
    throw new IntegrationError('The calendar feed could not be read.');
  }

  ICAL.TimezoneService.reset();
  for (const tz of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz);

  const masters = new Map<string, InstanceType<typeof ICAL.Event>>();
  const exceptions: Array<InstanceType<typeof ICAL.Event>> = [];
  for (const component of root.getAllSubcomponents('vevent')) {
    const event = new ICAL.Event(component);
    if (event.isRecurrenceException()) exceptions.push(event);
    else masters.set(event.uid, event);
  }
  const standalone: Array<InstanceType<typeof ICAL.Event>> = [];
  for (const exception of exceptions) {
    const master = masters.get(exception.uid);
    if (master) master.relateException(exception);
    else standalone.push(exception);
  }

  const found = new Map<string, ExternalEvent>();
  const consider = (item: InstanceType<typeof ICAL.Event>, start: InstanceType<typeof ICAL.Time>, end: InstanceType<typeof ICAL.Time>) => {
    if (start.isDate) return;
    if (String(item.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return;
    const endAt = end.toJSDate();
    if (!(endAt.getTime() > since.getTime() && endAt.getTime() <= until.getTime())) return;
    const description = item.description?.trim();
    const location = item.location?.trim();
    const link = CONFERENCE_LINK.exec(`${description ?? ''} ${location ?? ''}`)?.[0];
    const event: ExternalEvent = {
      id: `gcal:${item.uid}:${endAt.toISOString()}`,
      source: 'gcal',
      kind: 'meeting_ended',
      title: item.summary?.trim() || 'Meeting',
      at: endAt.toISOString(),
      ...(link ? { url: link } : {}),
      ...(description ? { description: description.slice(0, 500) } : {}),
      ...(item.attendees.length > 0 ? { attendees: item.attendees.length } : {}),
    };
    found.set(event.id, event);
  };

  for (const master of masters.values()) {
    if (!master.isRecurring()) {
      consider(master, master.startDate, master.endDate);
      continue;
    }
    const iterator = master.iterator();
    const earliest = since.getTime() - EXCEPTION_MARGIN_MS;
    const latest = until.getTime() + EXCEPTION_MARGIN_MS;
    for (let count = 0; count < MAX_OCCURRENCES; count++) {
      const next = iterator.next();
      if (!next) break;
      const startedAt = next.toJSDate().getTime();
      if (startedAt > latest) break;
      if (startedAt < earliest) continue;
      const details = master.getOccurrenceDetails(next);
      consider(details.item, details.startDate, details.endDate);
    }
  }
  for (const orphan of standalone) consider(orphan, orphan.startDate, orphan.endDate);

  return [...found.values()].sort((a, b) => a.at.localeCompare(b.at));
}
