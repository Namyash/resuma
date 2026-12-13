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

/** A line of more than this many words that ends in ".", "!" or "?" is a sentence; a shorter one is a name ("Contoso!", "Sales Rep."). */
const SENTENCE_MIN_WORDS = 4;
const isSentence = (text: string) => /[.!?]$/.test(text.trim()) && wordCount(text) > SENTENCE_MIN_WORDS;

/** Whether a line sits right of its section's left edge (an indented description). */
function indentTest(lines: readonly Line[]): (line: Line) => boolean {
  const leftEdge = Math.min(...lines.map((line) => line.left));
  return (line) => line.left > leftEdge + INDENT_POINTS;
}

/** Whether a line is description: a bullet, indented from the section's edge, a long line, or a sentence. */
function descriptionTest(lines: readonly Line[]): (line: Line) => boolean {
  const isIndented = indentTest(lines);
  return (line) =>
    isBullet(line.text) || isIndented(line) || wordCount(line.text) > HEADING_MAX_WORDS * 1.5 || isSentence(line.text);
}

/** Whether a line can be part of a job's heading: short, not a sentence, not "Label: value". */
const isHeadingLike = (line: Line) => wordCount(line.text) <= HEADING_MAX_WORDS && !isSentence(line.text) && !isLabelLine(line.text);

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
  const ownPart = line.parts.length > 1 && isOnlyDates(lastPart);
  // A piece of dates alone that is no range lists them ("Summer 2012 and 2013"): the first is when the job started.
  const partDates = datesIn(lastPart, now);
  const single = ownPart ? partDates[0] : partDates.at(-1);
  if (!single) return null;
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

/**
 * Bullets that mark entries rather than points. When a section's bullets come at two depths and every plain line sits right
 * of the outer ones ("• Company   City" / "  Title   Dates" / "    ◦ what was done"), each outer bullet stands in front of
 * an entry's heading: it is taken off and the line moved to the plain lines' edge, so the heading reads like any other.
 * A section with one depth of bullets is left as it is.
 */
function withEntryBulletsUnmarked(lines: readonly Line[]): Line[] {
  const bulletLefts = lines.filter((line) => isBullet(line.text)).map((line) => line.left);
  const plainLines = lines.filter((line) => !isBullet(line.text));
  if (!bulletLefts.length || !plainLines.length) return [...lines];
  const outerLeft = Math.min(...bulletLefts);
  const plainLeft = Math.min(...plainLines.map((line) => line.left));
  const hasDeeperBullets = bulletLefts.some((left) => left > outerLeft + INDENT_POINTS);
  if (!hasDeeperBullets || plainLeft <= outerLeft + INDENT_POINTS) return [...lines];
  return lines.map((line) => {
    if (!isBullet(line.text) || line.left > outerLeft + INDENT_POINTS) return line;
    const [first, ...rest] = line.parts;
    const parts = [{ ...first!, text: withoutBullet(first!.text), left: plainLeft }, ...rest].filter((part) => part.text);
    if (!parts.length) return line;
    return { ...line, parts, text: parts.map((part) => part.text).join(" | "), left: plainLeft };
  });
}

/** A section's lines grouped into entries anchored on their dates (jobs, and projects written like jobs). */
export function datedEntriesOf(sectionLines: readonly Line[], now: Date): EntryLines[] {
  const lines = joinDateOnlyLines(withEntryBulletsUnmarked(sectionLines));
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

/**
 * One or two capitalised words: a town written alone after a comma ("Acme Corp, Springfield"). It has lower-case letters,
 * so an abbreviation ("Northwind Command, NWC") is not one; nor is an organisation's legal form ("Northwind Co., Ltd.").
 */
const SHORT_PLACE = /^\p{Lu}\p{Ll}[\p{L}.' -]*$/u;

/**
 * "Company, City, Region" → ["Company", "City, Region"]. A single town after the comma counts only when the piece is not
 * the first of the heading (`afterFirst`), because a first piece like "Manager, Operations" is a title.
 */
function splitTrailingPlace(segment: string, afterFirst: boolean, now: Date): [string, string | null] {
  const pieces = segment.split(/,\s+/);
  for (let start = 1; start < pieces.length; start++) {
    const rest = pieces.slice(start).join(", ");
    const lone = start === pieces.length - 1 && afterFirst && SHORT_PLACE.test(rest) && wordCount(rest) <= 2 && !ORGANISATION_ENDING.test(rest);
    if (isPlace(rest, now) || lone) return [pieces.slice(0, start).join(", "), rest];
  }
  return [segment, null];
}

/** A job's heading read into names (title, company) and places, in the order written. */
interface HeadingPieces {
  entities: HeadingPiece[];
  places: HeadingPiece[];
  /** Whether it says "Title at Company", which settles which name is which. */
  saidAt: boolean;
}

interface TitleCompanyPlace {
  title: string | null;
  company: string | null;
  location: string | null;
}

/**
 * An icon drawn from an icon font reads as a stray character: a lone lower-case letter or symbol in front of a date or a
 * place ("z July 2019", "* Springfield, IL"). Names and titles never start that way.
 */
const ICON_IN_FRONT = /^(?:\p{Ll}|[^\p{L}\p{N}\s&("'“‘])(?:\s+|$)/u;

/** The names and places of a job's heading lines, with dates and "(3 months)"-style notes taken out. */
function headingPiecesOf(heading: readonly Line[], now: Date): HeadingPieces {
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
      const segment = withoutTrailingDate(trimSeparators(trimSeparators(raw).replace(ICON_IN_FRONT, "")), now);
      if (!segment || !/\p{L}/u.test(segment) || isOnlyDates(segment)) continue;
      // "Northwind Co., Ltd." reads like "City, Region" but ends in an organisation's legal form: it is a name, not a place.
      const isPlaceNotOrganisation = isPlace(segment, now) && !ORGANISATION_ENDING.test(segment);
      if (isPlaceNotOrganisation || /^(?:remote|hybrid|on-?site)$/i.test(segment)) places.push({ text: segment, line: lineIndex });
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
  return { entities, places, saidAt };
}

/**
 * Which name is the title and which the company. `titleComesSecond` is what the whole section shows (see
 * {@link titlesComeSecondIn}); null when it shows nothing, and the job's own heading decides.
 */
function namedPieces({ entities, places, saidAt }: HeadingPieces, titleComesSecond: boolean | null): TitleCompanyPlace {
  let [title, company] = [entities[0] ?? null, entities[1] ?? null];
  if (title && company && !saidAt && titleComesSecond !== null) {
    if (titleComesSecond) [title, company] = [company, title];
  } else if (title && company && !saidAt) {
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
  // A sentence's full stop is dropped ("… at Chess Club."), an abbreviation's kept ("Acme Inc.", "Northwind Corp.").
  const withoutSentenceStop = (text: string) => (ORGANISATION_ENDING.test(text) ? text : text.replace(/(\p{L}{4,})\.$/u, "$1"));
  const clean = (piece: HeadingPiece | null) => (piece ? shorten(withoutSentenceStop(piece.text), MAX_SHORT_TEXT) : null);
  return { title: clean(title), company: clean(company), location: clean(place) };
}

/** A job's title, company and place from its heading lines (with dates and "(3 months)"-style notes taken out). */
export function titleCompanyPlace(heading: readonly Line[], now: Date): TitleCompanyPlace {
  return namedPieces(headingPiecesOf(heading, now), null);
}

/** A name with another in brackets after it: "Line Cook (Osteria Verde)". Brackets with numbers are notes. */
const NAME_WITH_BRACKETED_NAME = /^(.+?)\s*\(([^()\d]*\p{L}[^()\d]*)\)$/u;

/**
 * Jobs written "Title (Company)" split into their two names, when the section writes at least two jobs this way with
 * different names in the brackets. One job alone, or the same word in every bracket ("(Contract)"), is a note.
 */
function withBracketedCompaniesSplit(jobs: readonly HeadingPieces[]): HeadingPieces[] {
  const bracketed = (pieces: HeadingPieces) => (pieces.entities.length === 1 && !pieces.saidAt ? pieces.entities[0]!.text.match(NAME_WITH_BRACKETED_NAME) : null);
  const names = new Set(jobs.map(bracketed).filter((match) => match).map((match) => match![2]!.trim().toLowerCase()));
  if (jobs.filter(bracketed).length < 2 || names.size < 2) return [...jobs];
  return jobs.map((pieces) => {
    const match = bracketed(pieces);
    if (!match) return pieces;
    const line = pieces.entities[0]!.line;
    return { ...pieces, entities: [{ text: match[1]!.trim(), line }, { text: match[2]!.trim(), line }] };
  });
}

/** Little words that say nothing about a name ("Head of Sales and Marketing"). */
const LINKING_WORDS = new Set(["and", "the", "for", "of", "at", "in", "on", "with", "to"]);
/** Words are compared on their first letters, so "Engineer" and "Engineering" count as one word. */
const SHARED_WORD_PREFIX = 5;
/** At least this many jobs must share words in one place before the section's layout is trusted over each heading's own clues. */
const MIN_JOBS_SHARING_WORDS = 2;

/** What one place in a section's headings shows across its jobs. */
interface NamesAcrossJobs {
  /** How many different names share a word with another different name ("Software Engineer", "Software Engineering Intern"). */
  sharingWords: number;
  /** Whether a name is written more than once. */
  repeats: boolean;
}

function namesAcrossJobs(texts: readonly string[]): NamesAcrossJobs {
  const distinct = [...new Set(texts.map((text) => text.toLowerCase().trim()))];
  const wordsOf = distinct.map(
    (text) => new Set(text.split(/[^\p{L}]+/u).filter((word) => word.length >= 3 && !LINKING_WORDS.has(word)).map((word) => word.slice(0, SHARED_WORD_PREFIX))),
  );
  const sharingWords = wordsOf.filter((words, i) => wordsOf.some((other, j) => j !== i && [...words].some((word) => other.has(word)))).length;
  return { sharingWords, repeats: distinct.length < texts.length };
}

/**
 * Whether a section writes each job's title after its company ("FABRIKAM | SOFTWARE ENGINEER", or a company line over a
 * title line), read from the section as a whole: job titles share words from job to job ("Software Engineer", "Software
 * Engineering Intern") while employers' names rarely do. It decides only when one side shares words and the other shows
 * nothing at all, neither shared words nor a name written twice: employers share words too ("Fabrikam Research", "Contoso
 * Research"), and a title repeats ("Research Intern" four times) as often as an employer does (one employer for three roles).
 * Otherwise null, and each job's own heading decides.
 */
function titlesComeSecondIn(jobs: readonly HeadingPieces[]): boolean | null {
  const named = jobs.filter((pieces) => pieces.entities.length >= 2 && !pieces.saidAt);
  const first = namesAcrossJobs(named.map((pieces) => pieces.entities[0]!.text));
  const second = namesAcrossJobs(named.map((pieces) => pieces.entities[1]!.text));
  const showsNothing = (side: NamesAcrossJobs) => side.sharingWords === 0 && !side.repeats;
  if (second.sharingWords >= MIN_JOBS_SHARING_WORDS && showsNothing(first)) return true;
  if (first.sharingWords >= MIN_JOBS_SHARING_WORDS && showsNothing(second)) return false;
  return null;
}

/** The jobs of one experience section, in the order written. */
export function experienceOf(sectionLines: readonly Line[], now: Date): Experience[] {
  if (!sectionLines.length) return [];
  const entries = datedEntriesOf(sectionLines, now);
  const headings = withBracketedCompaniesSplit(entries.map((job) => headingPiecesOf(job.heading, now)));
  const titleComesSecond = titlesComeSecondIn(headings);
  return entries
    .map((job, index) => {
      const { title, company, location } = namedPieces(headings[index]!, titleComesSecond);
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
