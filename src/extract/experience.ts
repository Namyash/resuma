import type { Line } from "../read/line.js";
import type { Experience } from "../types.js";
import { isPlace } from "./contact.js";
import { dateRangesIn, datesIn, isOnlyDates, isRangeSplitAcross, monthsBetween, withoutDates, type FoundRange } from "./dates.js";
import { continuesLine } from "./lists.js";
import { isBullet, isLabelLine, joinWrapped, shorten, trimSeparators, withoutBullet, wordCount } from "./text.js";

/**
 * Reads the jobs of an experience section. Each job is anchored on the line that carries its date range. The job's
 * title, company and place sit on that line and on up to three short lines next to it: above it in most résumés,
 * below it in others. Which side is learned from the section's first job and used for all of them. Bullets and
 * indented or long lines are the job's description. A section without dates (common for students) is split into blocks
 * of short lines followed by their description, and a section of bullets alone into one entry per heading-like bullet.
 */

/** A line that starts this many points right of its section's left edge belongs to the entry above (an indented description). */
const INDENT_POINTS = 4;
/** A job's heading line is short: longer lines are its description. */
const HEADING_MAX_WORDS = 12;
/** At most this many short lines make up a job's heading next to its dated line. */
const HEADING_MAX_LINES = 3;
/** The longest text kept for a title, company or place. */
const MAX_SHORT_TEXT = 120;
/**
 * Words that end an organisation's name ("Acme Inc.", "Northwind Labs", "City College"). Legal forms and kinds of
 * organisation only, not any organisation's name: used to tell a company from a job title when the layout cannot.
 */
const ORGANISATION_ENDING =
  /\b(?:inc|incorporated|llc|llp|ltd|limited|pvt|plc|gmbh|ag|s\.?a|b\.?v|n\.?v|corp|corporation|co|company|group|holdings|technologies|technology|solutions|systems|labs?|laboratories|university|college|institute|school|academy|hospital|clinic|bank|agency|foundation|associates|partners|consulting|consultants|services|enterprises|industries|studios?|ventures|international|global|council|ministry|department|authority)\.?$/i;
/** Separators between a job's title, company and place on one line. */
const STRONG_SEPARATOR = /\s+[|–—]\s+|\s*[|·•]\s*|\s+-\s+|\s+@\s+|\s*;\s*/;

export interface EntryLines {
  heading: Line[];
  dates: FoundRange | null;
  body: Line[];
}

/** Whether a line sits right of its section's left edge (an indented description). */
function indentTest(lines: readonly Line[]): (line: Line) => boolean {
  const leftEdge = Math.min(...lines.map((line) => line.left));
  return (line) => line.left > leftEdge + INDENT_POINTS;
}

/** Whether a line is description: a bullet, indented from the section's edge, a long line, or a sentence. */
function descriptionTest(lines: readonly Line[]): (line: Line) => boolean {
  const isIndented = indentTest(lines);
  return (line) =>
    isBullet(line.text) || isIndented(line) || wordCount(line.text) > HEADING_MAX_WORDS * 1.5 || (/[.!?]$/.test(line.text.trim()) && wordCount(line.text) > 4);
}

/** Whether a line can be part of a job's heading: short, not a sentence, not "Label: value". */
const isHeadingLike = (line: Line) => wordCount(line.text) <= HEADING_MAX_WORDS && !/[.!?]$/.test(line.text.trim()) && !isLabelLine(line.text);

/**
 * The dates that anchor a job on this line, or null. The line must be a heading's length (dates may sit anywhere in it:
 * "Title  Jan 2019 – Present  Company, City"), or start with its dates ("Aug 2014 to May 2015 Company – did this…"), so a
 * sentence that mentions a period ("grew sales from 2019 to 2021 by…") does not start a job. A single date counts too
 * ("Supervisor  01/2014": a start with no end written), when it is in its own piece or ends the line with its month.
 * `isIndented`: whether the line sits right of the section's edge (a description).
 */
function anchorDates(line: Line, isIndented: boolean, now: Date): FoundRange | null {
  if (isIndented || isBullet(line.text)) return null;
  const words = wordCount(withoutDates(line.text, now));
  const isSentence = /[.!?]$/.test(line.text.trim());
  const range = dateRangesIn(line.text, now)[0];
  if (range) {
    const startsWithDates = trimSeparators(line.text.slice(0, range.index)) === "";
    return startsWithDates || (words <= HEADING_MAX_WORDS && !isSentence) ? range : null;
  }
  if (words > HEADING_MAX_WORDS || isSentence) return null;
  const lastPart = line.parts.at(-1)!.text;
  const single = datesIn(lastPart, now).at(-1);
  if (!single) return null;
  const ownPart = line.parts.length > 1 && isOnlyDates(lastPart);
  const endsWithMonth = single.month !== null && trimSeparators(lastPart.slice(lastPart.lastIndexOf(single.text) + single.text.length)) === "";
  if (!ownPart && !endsWithMonth) return null;
  return { written: single.text, index: line.text.lastIndexOf(single.text), start: single, end: null, current: false };
}

/**
 * Dates written over several lines, joined into one line: lines of dates alone ("June 2013" / "to" / "March 2016"), and
 * a heading whose range wraps at the edge of the page ("Engineer · Company · Jan 2022 to" / "present").
 */
function joinDateOnlyLines(lines: readonly Line[]): Line[] {
  const joined: Line[] = [];
  for (const line of lines) {
    const previous = joined.at(-1);
    const datesAlone = previous && isOnlyDates(previous.text) && isOnlyDates(line.text) && previous.page === line.page;
    if (previous && isRangeSplitAcross(previous.text, line.text)) {
      // The end goes onto the heading's last piece; anything after it on the second line ("present | City") stays a piece.
      const [end, ...rest] = line.parts;
      const lastPart = previous.parts.at(-1)!;
      const parts = [...previous.parts.slice(0, -1), { ...lastPart, text: `${lastPart.text} ${end!.text}`, right: end!.right }, ...rest];
      joined[joined.length - 1] = { ...previous, parts, text: parts.map((part) => part.text).join(" | "), right: Math.max(previous.right, line.right) };
    } else if (datesAlone) {
      const text = `${previous.text} ${line.text}`;
      joined[joined.length - 1] = { ...previous, text, parts: [{ text, left: previous.left, right: line.right }], right: Math.max(previous.right, line.right) };
    } else joined.push(line);
  }
  return joined;
}

/** A section's lines grouped into entries anchored on their dates (jobs, and projects written like jobs). */
export function datedEntriesOf(sectionLines: readonly Line[], now: Date): EntryLines[] {
  const lines = joinDateOnlyLines(sectionLines);
  const isDescription = descriptionTest(lines);
  const isIndented = indentTest(lines);
  const anchors = lines.map((line) => anchorDates(line, isIndented(line), now));
  const canHead = (index: number) => {
    const line = lines[index];
    const above = lines[index - 1];
    const wrapped = Boolean(line && above && continuesLine(above, line));
    return Boolean(line && !anchors[index] && !isDescription(line) && isHeadingLike(line) && !wrapped);
  };

  if (!anchors.some(Boolean)) return blocksWithoutDates(lines, isDescription);

  // Where the heading lines sit, learned from the first job: below its dates when nothing heading-like is above them.
  const first = anchors.findIndex(Boolean);
  const headingBelow = !canHead(first - 1) && canHead(first + 1);

  const claimed = new Set<number>();
  const jobs: { anchor: number; heading: number[] }[] = [];
  for (const [index, range] of anchors.entries()) {
    if (!range) continue;
    const heading: number[] = [];
    const step = headingBelow ? 1 : -1;
    for (let other = index + step; heading.length < HEADING_MAX_LINES && canHead(other) && !claimed.has(other); other += step) heading.push(other);
    // With the heading above, a place written just below the dated line still belongs to it ("City, Region").
    if (!headingBelow && canHead(index + 1) && isPlace(lines[index + 1]!.text, now)) heading.push(index + 1);
    for (const line of heading) claimed.add(line);
    jobs.push({ anchor: index, heading });
  }

  // A job written without dates among dated ones ("Intern – Company (3 months)"): a heading-like line that looks like the
  // dated jobs' headings (same size and boldness), comes after a description or at the start, and has a description below.
  const lookOf = (line: Line) => `${Math.round(line.size)}|${line.bold}`;
  const headingLooks = new Set(jobs.flatMap((job) => [job.anchor, ...job.heading]).map((i) => lookOf(lines[i]!)));
  const startsUndatedJob = (index: number) =>
    canHead(index) &&
    !claimed.has(index) &&
    headingLooks.has(lookOf(lines[index]!)) &&
    (index === 0 || isDescription(lines[index - 1]!)) &&
    Boolean(lines[index + 1] && isDescription(lines[index + 1]!));

  // Entries in reading order; every other line describes the entry it follows (lines before the first, the first).
  const entries: EntryLines[] = [];
  const entryOfJob = new Map<number, EntryLines>();
  let current: EntryLines | null = null;
  const waitingForFirst: Line[] = [];
  for (const [index, line] of lines.entries()) {
    const job = jobs.findIndex((candidate) => candidate.anchor === index || candidate.heading.includes(index));
    if (job >= 0) {
      if (!entryOfJob.has(job)) {
        const entry: EntryLines = { heading: [...jobs[job]!.heading, jobs[job]!.anchor].sort((a, b) => a - b).map((i) => lines[i]!), dates: anchors[jobs[job]!.anchor]!, body: [] };
        entryOfJob.set(job, entry);
        entries.push(entry);
      }
      current = entryOfJob.get(job)!;
    } else if (startsUndatedJob(index)) {
      current = { heading: [line], dates: null, body: [] };
      entries.push(current);
    } else if (current) current.body.push(line);
    else waitingForFirst.push(line);
  }
  entries[0]?.body.unshift(...waitingForFirst);
  return entries;
}

/** A section without dates: each run of short plain lines starts a job, and the lines after it are its description. */
function blocksWithoutDates(lines: readonly Line[], isDescription: (line: Line) => boolean): EntryLines[] {
  if (lines.every(isDescription)) return entriesFromBullets(lines);
  const jobs: EntryLines[] = [];
  let previousWasDescription = true;
  for (const [index, line] of lines.entries()) {
    // A line that carries on the one above (a paragraph wrapped at the column's edge) never starts an entry.
    const above = lines[index - 1];
    const wrapped = Boolean(above && continuesLine(above, line));
    const startsHeading = !wrapped && !isDescription(line) && isHeadingLike(line);
    const job = jobs.at(-1);
    if (startsHeading && (previousWasDescription || !job)) jobs.push({ heading: [line], dates: null, body: [] });
    else if (startsHeading && job && !job.body.length && job.heading.length < HEADING_MAX_LINES) job.heading.push(line);
    else if (job) job.body.push(line);
    else jobs.push({ heading: [], dates: null, body: [line] });
    previousWasDescription = !startsHeading;
  }
  return jobs;
}

/**
 * A section written only as bullets: each outermost bullet that reads like an entry's heading starts an entry ("• Intern
 * at Company (2 months):", "• Member | Club", or a short bullet with lines nested under it); the rest is description.
 * With no such bullet, the whole section is one entry's description.
 */
function entriesFromBullets(lines: readonly Line[]): EntryLines[] {
  const outermost = Math.min(...lines.filter((line) => isBullet(line.text)).map((line) => line.left), Infinity);
  const startsEntry = (line: Line, next: Line | undefined) => {
    const text = withoutBullet(line.text).replace(/[:.]\s*$/, "");
    if (!isBullet(line.text) || line.left > outermost + 2 || wordCount(text) > HEADING_MAX_WORDS) return false;
    const namesPlace = /\s(?:at|@)\s|\s[|–—]\s|\(.*\)/.test(text) || /:\s*$/.test(line.text);
    const hasNestedLines = Boolean(next && next.left > line.left + INDENT_POINTS && !isBullet(next.text));
    return namesPlace || hasNestedLines;
  };
  const entries: EntryLines[] = [];
  for (const [index, line] of lines.entries()) {
    if (startsEntry(line, lines[index + 1])) entries.push({ heading: [line], dates: null, body: [] });
    else if (entries.length) entries.at(-1)!.body.push(line);
    else entries.push({ heading: [], dates: null, body: [line] });
  }
  return entries;
}

/** The description lines as a list: one item per bullet or paragraph, with lines wrapped onto the next joined back. */
export function descriptionItems(body: readonly Line[]): string[] {
  const items: string[][] = [];
  for (const [index, line] of body.entries()) {
    const text = withoutBullet(line.text);
    if (!text) continue;
    const previous = body[index - 1];
    const item = items.at(-1);
    const carriesOn =
      item &&
      previous &&
      !isBullet(line.text) &&
      // A line indented under a bullet, or one that starts in lower case or follows a line with no full stop, is wrapped.
      (line.left > previous.left + 1 || /^[\p{Ll}(]/u.test(text) || !/[.!?:]$/.test(previous.text.trim()));
    if (carriesOn) item.push(text);
    else items.push([text]);
  }
  return items.map((lines) => joinWrapped(lines));
}

interface HeadingPiece {
  text: string;
  line: number;
}

/** A piece without the single date that ends it ("Supervisor 01/2014" → "Supervisor"), as a job with only a start date writes it. */
function withoutTrailingDate(piece: string, now: Date): string {
  const last = datesIn(piece, now).at(-1);
  if (!last || !piece.trimEnd().endsWith(last.text)) return piece;
  return trimSeparators(piece.slice(0, piece.lastIndexOf(last.text)));
}

/** One or two capitalised words: a town written alone after a comma ("Acme Corp, Springfield"). */
const SHORT_PLACE = /^\p{Lu}[\p{L}.' -]*$/u;

/**
 * "Company, City, Region" → ["Company", "City, Region"]. A single town after the comma counts only when the piece is not
 * the first of the heading (`afterFirst`), because a first piece like "Manager, Operations" is a title.
 */
function splitTrailingPlace(segment: string, afterFirst: boolean, now: Date): [string, string | null] {
  const pieces = segment.split(/,\s+/);
  for (let start = 1; start < pieces.length; start++) {
    const rest = pieces.slice(start).join(", ");
    const lone = start === pieces.length - 1 && afterFirst && SHORT_PLACE.test(rest) && wordCount(rest) <= 2;
    if (isPlace(rest, now) || lone) return [pieces.slice(0, start).join(", "), rest];
  }
  return [segment, null];
}

/** A job's title, company and place from its heading lines (with dates and "(3 months)"-style notes taken out). */
export function titleCompanyPlace(heading: readonly Line[], now: Date): { title: string | null; company: string | null; location: string | null } {
  const entities: HeadingPiece[] = [];
  const places: HeadingPiece[] = [];
  let saidAt = false;
  for (const [lineIndex, line] of heading.entries()) {
    const text = withoutDates(line.parts.map((part) => part.text).join(" | "), now)
      // Notes in brackets with numbers ("(3 months)") or "still going" words ("(Present)") are not names.
      .replace(/\([^)]*\d[^)]*\)|\(\s*(?:present|current|ongoing)?\s*\)/gi, " ")
      .replace(/\s+/g, " ");
    // "Engineer at Company": what comes before "at" is the title and what follows is the company, in that order.
    const at = text.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
    if (at) saidAt = true;
    const segments = at ? [at[1]!, ...at[2]!.split(STRONG_SEPARATOR)] : text.split(STRONG_SEPARATOR);
    for (const raw of segments) {
      const segment = withoutTrailingDate(trimSeparators(raw), now);
      if (!segment || !/\p{L}/u.test(segment) || isOnlyDates(segment)) continue;
      if (isPlace(segment, now) || /^(?:remote|hybrid|on-?site)$/i.test(segment)) places.push({ text: segment, line: lineIndex });
      else {
        const [entity, place] = splitTrailingPlace(segment, entities.length > 0, now);
        entities.push({ text: entity, line: lineIndex });
        if (place) places.push({ text: place, line: lineIndex });
      }
    }
  }

  // "Title, Company" reads exactly like "City, Region": a heading left with no title at all had its title and company
  // taken for a place, and one with a single piece written "A, B" names both in it.
  if (!entities.length && places.length) entities.push(places.shift()!);
  if (entities.length === 1 && entities[0]!.text.includes(", ") && !saidAt) {
    const [first, ...rest] = entities[0]!.text.split(/,\s+/);
    entities.splice(0, 1, { text: first!, line: entities[0]!.line }, { text: rest.join(", "), line: entities[0]!.line });
  }

  let [title, company] = [entities[0] ?? null, entities[1] ?? null];
  if (title && company && !saidAt) {
    // The organisation is usually written next to its place, and its name often ends in "Inc", "Ltd", "University"…
    const placeLines = new Set(places.map((p) => p.line));
    const titleLooksLikeCompany =
      (ORGANISATION_ENDING.test(title.text) && !ORGANISATION_ENDING.test(company.text)) ||
      (placeLines.has(title.line) && !placeLines.has(company.line) && title.line !== company.line);
    if (titleLooksLikeCompany) [title, company] = [company, title];
  }
  // "Company, Town" reads exactly like "City, Region": when the job names no company otherwise, the first piece is the company.
  let place = places[0] ?? null;
  if (title && !company && place && place.text.includes(",")) {
    const [first, ...rest] = place.text.split(/,\s*/);
    company = { text: first!, line: place.line };
    place = { text: rest.join(", "), line: place.line };
  }
  // A sentence's full stop is dropped ("… at Chess Club."), an abbreviation's kept ("Acme Inc.").
  const clean = (piece: HeadingPiece | null) => (piece ? shorten(piece.text.replace(/(\p{L}{4,})\.$/u, "$1"), MAX_SHORT_TEXT) : null);
  return { title: clean(title), company: clean(company), location: clean(place) };
}

/** The jobs of one experience section, in the order written. */
export function experienceOf(sectionLines: readonly Line[], now: Date): Experience[] {
  if (!sectionLines.length) return [];
  return datedEntriesOf(sectionLines, now)
    .map((job) => {
      const { title, company, location } = titleCompanyPlace(job.heading, now);
      const startDate = job.dates?.start ?? null;
      const current = job.dates?.current ?? false;
      return {
        title,
        company,
        location,
        startDate,
        endDate: job.dates?.end ?? null,
        current,
        // A single date gives a start but no length: the duration is only known with an end or "present".
        durationMonths: startDate && (job.dates?.end || current) ? monthsBetween(startDate, job.dates?.end ?? null, now) : null,
        description: descriptionItems(job.body),
      };
    })
    .filter((job) => job.title || job.company || job.startDate || job.description.length);
}
