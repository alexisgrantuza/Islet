import {
  addDays,
  dayKey,
  diffDays,
  lastDayOfMonth,
  localParts,
  parseDayKey,
  toDueString,
  weekdayOf,
  zonedTimeToEpoch,
} from '../time';

export interface DueParse {
  due?: string;
  /** Input with the recognised date and time phrases removed. */
  rest: string;
}

interface Span {
  start: number;
  end: number;
}

interface DayHit extends Span {
  day: string;
  /** Time implied by the phrase itself (e.g. "eod", "in 2 hours"). */
  time?: { hour: number; minute: number };
  /** The phrase fixes the exact moment, so a separate clock time is ignored. */
  exact?: boolean;
}

interface TimeHit extends Span {
  hour: number;
  minute: number;
}

const WEEKDAY_NAMES: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
};
const WEEKDAY_ABBR: Record<string, number> = {
  sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6,
};
const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9, october: 10, oct: 10,
  november: 11, nov: 11, december: 12, dec: 12,
};
const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12,
};

const MONTH_PATTERN = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
const NOT_A_DEADLINE = /\b(?:last|previous|past|every|each|from|since|after)\s+$/i;
const LEADING_PREPOSITION = /(?:\b(?:no later than|due(?: on| by)?|by|before|until|till|on|at|for|around)\s+|@\s*)$/i;
const EXPLICIT_TIME_GAP = /^\s*(?:on|of|at|,)?\s*$/i;

function overlaps(a: Span, b: Span): boolean {
  return a.start < b.end && b.start < a.end;
}

function withPreposition(text: string, span: Span): Span {
  const m = LEADING_PREPOSITION.exec(text.slice(0, span.start));
  return m ? { start: span.start - m[0].length, end: span.end } : span;
}

function weekdayOnOrAfter(from: string, weekday: number): string {
  return addDays(from, (weekday - weekdayOf(from) + 7) % 7);
}

function mondayOfNextWeek(today: string): string {
  return addDays(today, (8 - weekdayOf(today)) % 7 || 7);
}

function resolveMonthDay(month: number, day: number, explicitYear: number | undefined, today: string): string | undefined {
  const { year: thisYear } = parseDayKey(today);
  const build = (y: number) => (day >= 1 && day <= lastDayOfMonth(y, month) ? toDueString(y, month, day) : undefined);
  if (explicitYear !== undefined) return build(explicitYear);
  const candidate = build(thisYear);
  if (candidate === undefined) return undefined;
  // A date a few weeks in the past more likely means "already late" than "next year".
  return diffDays(candidate, today) > 30 ? build(thisYear + 1) : candidate;
}

function findTime(text: string): TimeHit | undefined {
  const candidates: TimeHit[] = [];

  for (const m of text.matchAll(/\b(noon|midnight)\b/gi)) {
    const start = m.index ?? 0;
    const noon = m[1]!.toLowerCase() === 'noon';
    candidates.push({ start, end: start + m[0].length, hour: noon ? 12 : 23, minute: noon ? 0 : 59 });
  }

  for (const m of text.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b\.?/gi)) {
    const hour12 = Number(m[1]);
    const minute = m[2] === undefined ? 0 : Number(m[2]);
    if (hour12 < 1 || hour12 > 12 || minute > 59) continue;
    const start = m.index ?? 0;
    const pm = m[3]!.toLowerCase() === 'p';
    candidates.push({ start, end: start + m[0].length, hour: (hour12 % 12) + (pm ? 12 : 0), minute });
  }

  for (const m of text.matchAll(/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:]|\s*[ap]\.?m)/gi)) {
    const start = m.index ?? 0;
    candidates.push({ start, end: start + m[0].length, hour: Number(m[1]), minute: Number(m[2]) });
  }

  candidates.sort((a, b) => a.start - b.start);
  return candidates.find((c, i) => !candidates.slice(0, i).some((o) => overlaps(o, c)));
}

function findDays(text: string, now: Date, tz: string, today: string): DayHit[] {
  const hits: DayHit[] = [];
  const push = (m: RegExpMatchArray, hit: Omit<DayHit, 'start' | 'end'>) => {
    const start = m.index ?? 0;
    if (NOT_A_DEADLINE.test(text.slice(0, start))) return;
    hits.push({ start, end: start + m[0].length, ...hit });
  };
  const weekdayDay = (weekday: number, next: boolean) =>
    next ? weekdayOnOrAfter(mondayOfNextWeek(today), weekday) : weekdayOnOrAfter(today, weekday);

  for (const m of text.matchAll(/\b(tomorrow|tmrw|tmr|today|tonight)\b(?!['’]s)/gi)) {
    const word = m[1]!.toLowerCase();
    push(m, { day: word === 'tomorrow' || word === 'tmrw' || word === 'tmr' ? addDays(today, 1) : today });
  }

  for (const m of text.matchAll(/\b(?:(this|next)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b(?!['’]s)/gi)) {
    push(m, { day: weekdayDay(WEEKDAY_NAMES[m[2]!.toLowerCase()]!, m[1]?.toLowerCase() === 'next') });
  }

  // Abbreviations such as "sat" or "wed" are also ordinary words, so they need a preposition.
  for (const m of text.matchAll(/\b(by|on|before|until|this|next)\s+(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b\.?/gi)) {
    const weekday = WEEKDAY_ABBR[m[2]!.toLowerCase()];
    if (weekday !== undefined) push(m, { day: weekdayDay(weekday, m[1]!.toLowerCase() === 'next') });
  }

  for (const m of text.matchAll(/\bnext\s+week\b/gi)) {
    push(m, { day: weekdayOnOrAfter(mondayOfNextWeek(today), 5) });
  }
  for (const m of text.matchAll(/\bthis\s+week\b/gi)) {
    const weekend = weekdayOf(today) === 0 || weekdayOf(today) === 6;
    push(m, { day: weekdayOnOrAfter(weekend ? mondayOfNextWeek(today) : today, 5) });
  }

  for (const m of text.matchAll(/\b(?:eow|(?:the\s+)?end of (?:the )?week)\b/gi)) {
    push(m, { day: weekdayOnOrAfter(today, 5), time: { hour: 17, minute: 0 } });
  }
  for (const m of text.matchAll(/\b(?:eod|cob|(?:the\s+)?end of (?:the )?day|close of business)\b/gi)) {
    push(m, { day: today, time: { hour: 17, minute: 0 } });
  }
  for (const m of text.matchAll(/\b(?:eom|(?:the\s+)?end of (?:the )?month|this month)\b/gi)) {
    const { year, month } = parseDayKey(today);
    push(m, { day: toDueString(year, month, lastDayOfMonth(year, month)) });
  }

  const relative = /\bin\s+(\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(minutes?|mins?|hours?|hrs?|days?|weeks?)\b/gi;
  for (const m of text.matchAll(relative)) {
    const amount = /^\d/.test(m[1]!) ? Number(m[1]) : NUMBER_WORDS[m[1]!.toLowerCase()];
    if (amount === undefined) continue;
    const unit = m[2]!.toLowerCase();
    if (unit.startsWith('d') || unit.startsWith('w')) {
      push(m, { day: addDays(today, amount * (unit.startsWith('w') ? 7 : 1)) });
    } else {
      const ms = amount * (unit.startsWith('h') ? 3_600_000 : 60_000);
      const p = localParts(Math.floor((now.getTime() + ms) / 60_000) * 60_000, tz);
      push(m, { day: toDueString(p.year, p.month, p.day), time: { hour: p.hour, minute: p.minute }, exact: true });
    }
  }

  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= lastDayOfMonth(year, month)) {
      push(m, { day: toDueString(year, month, day) });
    }
  }

  // "by the 15th", "on the 28th": the next time that day of the month comes round (today counts). With a month named, the patterns below take over.
  const ordinal = new RegExp(`\\bthe\\s+(\\d{1,2})(?:st|nd|rd|th)\\b(?!\\s+(?:of\\s+)?(?:${MONTH_PATTERN})\\b)`, 'gi');
  for (const m of text.matchAll(ordinal)) {
    const wanted = Number(m[1]);
    const { year, month, day: todayDay } = parseDayKey(today);
    let y = year;
    let mo = month;
    if (wanted < todayDay) {
      mo += 1;
      if (mo > 12) {
        mo = 1;
        y += 1;
      }
    }
    if (wanted >= 1 && wanted <= lastDayOfMonth(y, mo)) push(m, { day: toDueString(y, mo, wanted) });
  }

  const monthFirst = new RegExp(`\\b(${MONTH_PATTERN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'gi');
  for (const m of text.matchAll(monthFirst)) {
    const day = resolveMonthDay(MONTHS[m[1]!.toLowerCase()]!, Number(m[2]), m[3] ? Number(m[3]) : undefined, today);
    if (day) push(m, { day });
  }
  const dayFirst = new RegExp(`\\b(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_PATTERN})\\b\\.?(?:,?\\s+(\\d{4}))?`, 'gi');
  for (const m of text.matchAll(dayFirst)) {
    const day = resolveMonthDay(MONTHS[m[2]!.toLowerCase()]!, Number(m[1]), m[3] ? Number(m[3]) : undefined, today);
    if (day) push(m, { day });
  }

  return hits.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
}

/** Picks the first hit, merging "EOD Friday" / "Friday EOD" into one deadline. */
function chooseDay(text: string, hits: DayHit[]): DayHit | undefined {
  const first = hits[0];
  if (!first) return undefined;
  const impliesTime = (h: DayHit) => h.time !== undefined && !h.exact;
  for (const other of hits.slice(1)) {
    if (overlaps(first, other)) continue;
    const [a, b] = first.start < other.start ? [first, other] : [other, first];
    if (!EXPLICIT_TIME_GAP.test(text.slice(a.end, b.start))) continue;
    if (impliesTime(a) && !b.time) return { start: a.start, end: b.end, day: b.day, time: a.time };
    if (impliesTime(b) && !a.time) return { start: a.start, end: b.end, day: a.day, time: b.time };
  }
  return first;
}

function cleanRest(text: string): string {
  return text
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/(?:^|\s)[,;:–—-]+(?=\s|$)/g, ' ')
    .replace(/\s+(?:by|on|at|before|until|till|for|due|around)\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '')
    .trim();
}

/**
 * Finds a deadline phrase in free text. Date-only results are `YYYY-MM-DD`;
 * results with a clock time are `YYYY-MM-DDTHH:mm` in the given time zone.
 */
export function parseDue(text: string, now: Date, tz: string): DueParse {
  const today = dayKey(now, tz);
  const dayHit = chooseDay(text, findDays(text, now, tz, today));
  const timeHit = dayHit?.exact ? undefined : findTime(text);

  if (!dayHit && !timeHit) return { rest: text.trim() };

  const removals: Span[] = [];
  let day = dayHit?.day;
  let time = dayHit?.time;
  if (dayHit) removals.push(withPreposition(text, dayHit));
  if (timeHit && !(dayHit && overlaps(dayHit, timeHit))) {
    removals.push(withPreposition(text, timeHit));
    time = { hour: timeHit.hour, minute: timeHit.minute };
    // ISO timestamps put a "T" between the date and the clock time.
    const dayRemoval = dayHit ? removals[0] : undefined;
    if (dayHit && dayRemoval && text[dayHit.end] === 'T' && timeHit.start === dayHit.end + 1) dayRemoval.end += 1;
  }

  if (!day) {
    // A bare clock time means today, or tomorrow once that time has passed.
    const p = localParts(now, tz);
    const passed = time!.hour * 60 + time!.minute <= p.hour * 60 + p.minute;
    day = passed ? addDays(today, 1) : today;
  }

  let due = day;
  if (time) {
    const { year, month, day: d } = parseDayKey(day);
    const stillAhead = zonedTimeToEpoch(year, month, d, time.hour, time.minute, tz) > now.getTime();
    // "EOD"/"EOW" after the cut-off collapse to the plain end-of-day deadline.
    const impliedOnly = dayHit?.time !== undefined && !dayHit.exact && time === dayHit.time;
    due = impliedOnly && !stillAhead ? day : toDueString(year, month, d, time.hour, time.minute);
  }

  let rest = text;
  for (const span of removals.sort((a, b) => b.start - a.start)) {
    rest = `${rest.slice(0, span.start)} ${rest.slice(span.end)}`;
  }
  return { due, rest: cleanRest(rest) };
}
