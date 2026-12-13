import type { ResumeDate } from "../types.js";

/**
 * Reads the dates résumés write ("Jan 2020", "January, 2020", "01/2020", "2020-01", "Summer 2019", "'19", "2020") and the
 * ranges made of them ("Jan 2020 – Present", "2019-21", "since 2018"), and works out durations and total years of work.
 * English month names and the usual "still there" words only: nothing about any trade.
 */

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?`;
const SEASON = String.raw`(?:spring|summer|fall|autumn|winter)`;
const YEAR = String.raw`(?:19|20)\d{2}`;
/** A year written with two digits after an apostrophe: "'19", "’19". */
const SHORT_YEAR = String.raw`['’‘]\d{2}`;
const DAY = String.raw`\d{1,2}(?:st|nd|rd|th)?`;

/** One date as written. Alternatives go from the most to the least specific, so "Jan 2020" is not read as just "2020". */
const DATE = [
  String.raw`(?:${DAY}\s+)?${MONTH}(?:\s+${DAY}(?=[\s,]))?[\s,.\-/'’]*(?:${YEAR}|${SHORT_YEAR})`,
  String.raw`${SEASON}[\s,]*(?:${YEAR}|${SHORT_YEAR})`,
  String.raw`(?<![\d/.\-])(?:0?[1-9]|1[0-2])\s*[/.\-]\s*${YEAR}`,
  String.raw`${YEAR}[/.\-](?:0[1-9]|1[0-2])(?![\d/.\-])`,
  String.raw`(?<![\d/.])${YEAR}(?!\d)`,
].join("|");

/** Words that mean "still doing it". */
const ONGOING = String.raw`(?:present|current(?:ly)?|now|today|ongoing|continuing|till\s+(?:date|now)|to\s+date|date)`;
const RANGE_JOIN = String.raw`\s*(?:-|–|—|~|→|\bto\b|\btill\b|\buntil\b|\bthrough\b|\bthru\b)\s*`;

/** "Jan 2020 – Mar 2022", "2019 to present", "2019-21" (the end written with two digits). */
const RANGE = new RegExp(String.raw`(${DATE})${RANGE_JOIN}(${DATE}|${ONGOING}\b|\d{2}(?!\d))`, "giu");
/** A date written with its month ("Sep. 2023", "March '19"): specific enough to pair with the next one without a joining word. */
const MONTH_DATE = String.raw`${MONTH}[\s,.\-/'’]*(?:${YEAR}|${SHORT_YEAR})`;
/**
 * "Sep. 2023 Mar. 2024", "Mar. 2021 Present": two dates with only a space between them, as a PDF reads when its dash is
 * drawn as a shape rather than written as a character. Only dates with months pair this way, so "2019 2021" stays two years.
 */
const RANGE_WITHOUT_JOIN = new RegExp(String.raw`(${MONTH_DATE})\s+(${MONTH_DATE}|${ONGOING}\b)`, "giu");
/** "Since 2019", "From March 2020" with no end: still going. */
const OPEN_RANGE = new RegExp(String.raw`\b(?:since|from)\s+(${DATE})(?!${RANGE_JOIN}(?:${DATE}|${ONGOING}))`, "giu");
const SINGLE_DATE = new RegExp(DATE, "giu");
const ONGOING_ALONE = new RegExp(String.raw`^${ONGOING}$`, "iu");
/** What a line holding only dates is made of, including a list of them ("Summer 2012 and 2013", "2019 & 2021"). */
const DATE_PIECE = new RegExp(String.raw`${DATE}|${ONGOING}|\b(?:to|till|until|through|since|from|and)\b|[-–—~→&]`, "giu");
/** A line that stops in the middle of a range: a date and a joining word at its end ("… · Jan 2022 to"). */
const OPEN_RANGE_AT_END = new RegExp(String.raw`(?:${DATE})${RANGE_JOIN}$`, "iu");
/** A line that starts with what can end a range: a date or a "still doing it" word ("present", "Dec 2021 | City"). */
const RANGE_END_AT_START = new RegExp(String.raw`^(?:${DATE}|${ONGOING})(?![\p{L}\p{N}])`, "iu");

/** Dates further ahead than this many years are not a believable start or end (a graduation can be a few years away). */
const LATEST_YEARS_AHEAD = 8;
const EARLIEST_YEAR = 1950;
/** A range longer than a working life is two unrelated numbers, not dates. */
const LONGEST_RANGE_MONTHS = 50 * 12;

/** A date range found in a text: where it is, its two ends, and whether it runs to today. */
export interface FoundRange {
  written: string;
  index: number;
  start: ResumeDate;
  /** null when the range runs to today. */
  end: ResumeDate | null;
  current: boolean;
}

/** A written date as year and month, or null when it is not a believable date. `now` bounds how far ahead it may be. */
export function readDate(written: string, now: Date): ResumeDate | null {
  const text = written.trim();
  const lower = text.toLowerCase();
  let year: number | null = null;
  const fourDigits = lower.match(/(?:19|20)\d{2}/);
  if (fourDigits) year = Number(fourDigits[0]);
  else {
    const short = lower.match(/['’‘](\d{2})/);
    if (short) {
      const twoDigits = Number(short[1]);
      // "'19" is 2019 unless that is too far ahead, then 1919 would be absurd too: 19xx for anything past the near future.
      year = twoDigits <= (now.getUTCFullYear() % 100) + LATEST_YEARS_AHEAD ? 2000 + twoDigits : 1900 + twoDigits;
    }
  }
  if (year === null || year < EARLIEST_YEAR || year > now.getUTCFullYear() + LATEST_YEARS_AHEAD) return null;

  let month: number | null = null;
  const named = lower.match(new RegExp(MONTH, "u"));
  if (named) month = MONTH_NAMES.findIndex((name) => named[0].startsWith(name)) + 1;
  else {
    const before = lower.match(/^(\d{1,2})\s*[/.\-]\s*(?:19|20)\d{2}$/);
    const after = lower.match(/^(?:19|20)\d{2}\s*[/.\-]\s*(\d{2})$/);
    const value = Number((before ?? after)?.[1]);
    if (value >= 1 && value <= 12) month = value;
  }
  return { text, year, month: month && month > 0 ? month : null };
}

/** A date as a month count (year × 12 + month index); a bare year counts from January when it starts and to December when it ends. */
function monthNumber(date: ResumeDate, isEnd: boolean): number {
  const month = date.month ?? (isEnd ? 12 : 1);
  return date.year * 12 + (month - 1);
}

const todayOf = (now: Date): ResumeDate => ({ text: "", year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 });

/** Every date range written in a text, in order of appearance. */
export function dateRangesIn(text: string, now: Date): FoundRange[] {
  const found: FoundRange[] = [];
  const overlapsFound = (index: number, length: number) => found.some((range) => index < range.index + range.written.length && range.index < index + length);
  // Ranges with a joining word first; then dates side by side that no such range already covers.
  const matches = [...text.matchAll(RANGE), ...text.matchAll(RANGE_WITHOUT_JOIN)];
  for (const match of matches) {
    if (overlapsFound(match.index, match[0].length)) continue;
    const [written, startText = "", endText = ""] = match;
    const start = readDate(startText, now);
    if (!start) continue;
    let end: ResumeDate | null = null;
    let current = false;
    if (ONGOING_ALONE.test(endText.trim())) current = true;
    else if (/^\d{2}$/.test(endText.trim())) {
      // "2019-21": the end shares the start's century (and moves to the next one when it would run backwards).
      const century = Math.floor(start.year / 100) * 100;
      let year = century + Number(endText);
      if (year < start.year) year += 100;
      end = { text: endText.trim(), year, month: null };
    } else end = readDate(endText, now);
    if (!current && !end) continue;
    const startMonth = monthNumber(start, false);
    const endMonth = monthNumber(end ?? todayOf(now), true);
    if (endMonth < startMonth || endMonth - startMonth > LONGEST_RANGE_MONTHS) continue;
    found.push({ written: written.trim(), index: match.index, start, end, current });
  }
  for (const match of text.matchAll(OPEN_RANGE)) {
    const start = readDate(match[1] ?? "", now);
    if (start && !overlapsFound(match.index, match[0].length)) found.push({ written: match[0].trim(), index: match.index, start, end: null, current: true });
  }
  return found.sort((a, b) => a.index - b.index);
}

/** Every single date written in a text (each end of a range counts as one), in order. */
export function datesIn(text: string, now: Date): ResumeDate[] {
  return [...text.matchAll(SINGLE_DATE)].map((match) => readDate(match[0], now)).filter((date): date is ResumeDate => date !== null);
}

/** Whether a text holds nothing but dates and the words that join them ("June 2013", "to", "04/2013 – Current"). */
export function isOnlyDates(text: string): boolean {
  return /\d|present|current/i.test(text) && text.replace(DATE_PIECE, "").replace(/[\s,.()|\[\]]/g, "") === "";
}

/**
 * Whether a date range was split across two lines at the edge of the page: this line ends with a date and a joining word
 * ("Engineer · Company · Jan 2022 to") and the next one starts with the range's end ("present", "Dec 2021").
 */
export function isRangeSplitAcross(line: string, next: string): boolean {
  return OPEN_RANGE_AT_END.test(line.trim()) && RANGE_END_AT_START.test(next.trim());
}

/**
 * A text with its date ranges taken out, each replaced by " | " so the words on either side stay apart. Brackets that
 * held only the range go with it ("Acme (2019 – 2021)" → "Acme | ").
 */
export function withoutDates(text: string, now: Date): string {
  let result = text;
  for (const range of dateRangesIn(text, now).reverse()) {
    let start = range.index;
    let end = range.index + range.written.length;
    const opening = result.slice(0, start).match(/[([]\s*$/);
    const closing = result.slice(end).match(/^\s*[)\]]/);
    if (opening && closing) {
      start -= opening[0].length;
      end += closing[0].length;
    }
    result = `${result.slice(0, start)} | ${result.slice(end)}`;
  }
  return result;
}

/** How many months a range covers, counting both its first and last month; ranges to today end this month. */
export function monthsBetween(start: ResumeDate, end: ResumeDate | null, now: Date): number {
  return monthNumber(end ?? todayOf(now), true) - monthNumber(start, false) + 1;
}

/** Total years covered by the ranges, with months covered by more than one range counted once, to one decimal. Null with no ranges. */
export function yearsCovered(ranges: readonly { start: ResumeDate; end: ResumeDate | null }[], now: Date): number | null {
  const spans = ranges
    .map((range) => [monthNumber(range.start, false), monthNumber(range.end ?? todayOf(now), true) + 1] as [number, number])
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0]);
  if (!spans.length) return null;
  let months = 0;
  let [from, to] = spans[0]!;
  for (const [start, end] of spans.slice(1)) {
    if (start <= to) to = Math.max(to, end);
    else {
      months += to - from;
      [from, to] = [start, end];
    }
  }
  months += to - from;
  return Math.round((months / 12) * 10) / 10;
}
