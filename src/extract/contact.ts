import type { Line } from "../read/line.js";
import type { LinkKind, ResumeLink } from "../types.js";
import { dateRangesIn } from "./dates.js";
import { comparable, distinct, isAllCaps, isLabelLine, LABEL, shorten, wordCount } from "./text.js";

/** Finds the name, headline, e-mail addresses, phone numbers, web links and location of a résumé. */

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu;
/** A web address: "http(s)://…", "www.…", or a site name followed by a path ("site.com/in/someone"). */
const URL = /\b(?:https?:\/\/[^\s|,;()<>"]+|www\.[^\s|,;()<>"]+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/[^\s|,;()<>"]*)/giu;
/** Something that may be a phone number: digits with the spaces, dots, dashes and brackets phone numbers are written with. */
const PHONE_CANDIDATE = /(?:\+|\(\+?)?\d[\d\s().\-–]{5,}\d/g;
/** A phone number has 7 to 15 digits, with its country code (the international maximum). */
const PHONE_DIGITS = { min: 7, max: 15 };
/** Words that put a phone number on a line ("Phone:", "Mobile", "Tel"). */
const PHONE_WORDS = /\b(?:phone|mobile|mob|cell|tel|telephone|contact|ph|whatsapp)\b|[☎✆📞📱]/iu;

/** Sites that say what a link is; any other address is a personal website. */
const LINK_KINDS: [LinkKind, RegExp][] = [
  ["linkedin", /(?:^|\.)linkedin\.com$/],
  ["github", /(?:^|\.)github\.(?:com|io)$/],
  ["gitlab", /(?:^|\.)gitlab\.(?:com|io)$/],
  ["bitbucket", /(?:^|\.)bitbucket\.org$/],
  ["stackoverflow", /(?:^|\.)stackoverflow\.com$/],
  ["twitter", /(?:^|\.)(?:twitter|x)\.com$/],
  ["behance", /(?:^|\.)behance\.net$/],
  ["dribbble", /(?:^|\.)dribbble\.com$/],
  ["medium", /(?:^|\.)medium\.com$/],
  ["kaggle", /(?:^|\.)kaggle\.com$/],
];

/** A name is two to this many words. */
const NAME_MAX_WORDS = 5;
/** Letters, with the dots, apostrophes and hyphens names are written with ("O'Neil", "Jean-Luc", "J."). */
const NAME_WORD = /^\p{L}[\p{L}.'’-]*$/u;
/** Words a résumé's first line may hold instead of a name. */
const NOT_A_NAME = /^(?:resume|résumé|curriculum vitae|cv|bio-?data|profile|contact)$/iu;
/** Lines this far down the top of a résumé are past its name and headline. */
const TOP_LINES_FOR_NAME = 12;
/** A headline is a short line: longer ones are a summary. */
const HEADLINE_MAX_WORDS = 12;

export interface Contact {
  name: string | null;
  /** Whether the name stood out from the body text (larger or bold), which makes it more certain. */
  nameStandsOut: boolean;
  headline: string | null;
  emails: string[];
  phones: string[];
  links: ResumeLink[];
  location: string | null;
}

/** The kind of site a web address is on. */
export function linkKindOf(url: string): LinkKind {
  const host = url
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split(/[/?#]/)[0]!
    .toLowerCase();
  return LINK_KINDS.find(([, pattern]) => pattern.test(host))?.[0] ?? "website";
}

/** The e-mail addresses in a text, each once. */
export function emailsIn(text: string): string[] {
  return distinct([...text.matchAll(EMAIL)].map((m) => m[0].replace(/^mailto:/i, "")));
}

/** The web addresses in a text that are not part of an e-mail address, each once, without trailing punctuation. */
export function linksIn(text: string): string[] {
  const withoutEmails = text.replace(EMAIL, " ");
  return distinct([...withoutEmails.matchAll(URL)].map((m) => m[0].replace(/[.,;:)\]]+$/, "")));
}

/** The phone numbers in a text: 7–15 digits, not a date range or a year. */
export function phonesIn(text: string, now: Date): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(PHONE_CANDIDATE)) {
    const candidate = match[0].trim().replace(/[\s.\-–]+$/, "");
    const digits = candidate.replace(/\D/g, "").length;
    if (digits < PHONE_DIGITS.min || digits > PHONE_DIGITS.max) continue;
    // "2019 - 2021" and "01.2019 – 03.2020" have the digits of a phone number but are dates.
    if (dateRangesIn(candidate, now).length) continue;
    found.push(candidate);
  }
  return distinct(found);
}

const looksLikeName = (text: string) => {
  const words = text.split(/\s+/);
  return (
    words.length >= 2 &&
    words.length <= NAME_MAX_WORDS &&
    words.every((word) => NAME_WORD.test(word)) &&
    // Initials aside, a name's words start with a capital: "and the team" is a sentence.
    words.every((word) => /^\p{Lu}/u.test(word) || /^\p{Ll}{1,3}$/u.test(word)) &&
    !NOT_A_NAME.test(text)
  );
};

/** Text written in capitals turned to "Title Case" ("ANNE MARIE SMITH" → "Anne Marie Smith"), other text left alone. */
function nameCase(text: string): string {
  if (!isAllCaps(text)) return text;
  return text.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
}

/**
 * The person's name: among the first lines of the top of the résumé, the piece of two to five name-like words in the
 * largest text (the earliest when several are equally large). A piece that is also a job title further down is a
 * headline, not a name.
 */
function nameOf(top: readonly Line[], jobTitles: ReadonlySet<string>): { name: string; line: Line } | null {
  const candidates = top.slice(0, TOP_LINES_FOR_NAME).flatMap((line) =>
    line.parts
      .map((part) => part.text.replace(/^(?:name)\s*[:：]\s*/iu, "").trim())
      .filter((text) => looksLikeName(text) && !jobTitles.has(comparable(text)))
      .map((text) => ({ text, line })),
  );
  const best = [...candidates].sort((a, b) => b.line.size - a.line.size)[0];
  return best ? { name: shorten(nameCase(best.text), 100), line: best.line } : null;
}

/** Whether a piece of text is a contact detail (e-mail, phone, link) rather than words about the person. */
const isContactPiece = (text: string, now: Date) =>
  emailsIn(text).length > 0 || linksIn(text).length > 0 || phonesIn(text, now).length > 0 || PHONE_WORDS.test(text);

/**
 * Where the person lives: a "City, Region" or "City, Region, Country" piece of a top line (a postcode may follow), or
 * the value of an "Address:" or "Location:" label.
 */
function locationOf(top: readonly Line[], now: Date): string | null {
  for (const line of top) {
    for (const piece of line.parts.flatMap((part) => part.text.split(/\s*[|•·◦]\s*|\s{2,}/u))) {
      const labelled = piece.match(/^(?:address|location|based in|residence|city)\s*[:：]\s*(.+)$/iu);
      if (labelled) return shorten(labelled[1]!.trim(), 100);
      const text = piece.trim().replace(/^[\p{So}\p{Sk}]+\s*/u, "");
      if (isPlace(text, now)) return text;
    }
  }
  return null;
}

/** One place written as a name: one to three capitalised words. The last one may end with a postcode ("WA 98225", "SW1A 1AA"). */
const PLACE_NAME = /^\p{Lu}[\p{L}.'’ -]*?(?:\s+[A-Z0-9]{2,4}(?:\s?[A-Z0-9]{3})?)?$/u;

/** Whether a text is a place: "City, Region" or "City, Region, Country", and not a contact detail. */
export function isPlace(text: string, now: Date): boolean {
  if (!text || text.length > 60 || /@/.test(text) || isContactPiece(text, now)) return false;
  const places = text.split(",").map((place) => place.trim());
  if (places.length < 2 || places.length > 4) return false;
  return places.every((place, i) => PLACE_NAME.test(place) && wordCount(place) <= (i === places.length - 1 ? 4 : 3));
}

/** The short line just under the name that says what the person does, when there is one. */
function headlineOf(top: readonly Line[], nameLine: Line | null, name: string | null, now: Date): string | null {
  const start = nameLine ? top.indexOf(nameLine) : -1;
  // A headline can share the name's line ("Jane Doe | Data Analyst") or sit just below it.
  const sameLine = nameLine?.parts.map((p) => p.text).filter((text) => comparable(text) !== comparable(name ?? "")) ?? [];
  // Without a name, the first lines of the résumé are where a headline would be.
  const below = (start >= 0 ? top.slice(start + 1, start + 3) : top.slice(0, 2)).map((line) => line.text);
  for (const text of [...sameLine, ...below]) {
    const clean = text.trim();
    if (!clean || isContactPiece(clean, now) || isLabelLine(clean) || /@/.test(clean)) continue;
    if (wordCount(clean) > HEADLINE_MAX_WORDS || /[.!?]$/.test(clean) || dateRangesIn(clean, now).length) continue;
    if (isPlace(clean, now)) continue;
    return shorten(clean, 150);
  }
  return null;
}

/**
 * The contact details. `top`: the lines before the first heading; `contactLines`: lines of sections about contact
 * details; `allText`: the whole résumé, searched when the top has no e-mail or phone; `fileLinks`: addresses the file
 * links to without writing them out (a "LinkedIn" word linked to a profile).
 */
export function contactOf(
  top: readonly Line[],
  contactLines: readonly Line[],
  allLines: readonly Line[],
  fileLinks: readonly string[],
  jobTitles: ReadonlySet<string>,
  now: Date,
): Contact {
  const near = [...top, ...contactLines];
  const nearText = near.map((line) => line.text).join("\n");
  const allText = allLines.map((line) => line.text).join("\n");

  const emails = distinct([...emailsIn(nearText), ...emailsIn(allText), ...fileLinks.filter((l) => /^mailto:/i.test(l)).flatMap(emailsIn)]);
  // Phone numbers: in the top and contact lines, or on any line that says it holds one ("Phone: …").
  const phoneLines = [...near, ...allLines.filter((line) => PHONE_WORDS.test(line.text))];
  const phones = distinct([
    ...phoneLines.flatMap((line) => phonesIn(line.text.replace(LABEL, " "), now)),
    ...fileLinks.filter((l) => /^tel:/i.test(l)).map((l) => decodeURIComponent(l.replace(/^tel:/i, ""))),
  ]);
  // Written addresses first; an address the file only links to is added when no written one already names it. Sites
  // often link a longer form of the written address ("site.com/in/name" → "https://www.site.com/in/name-12ab?ref=x").
  const addressKey = (link: string) => link.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
  const links: ResumeLink[] = [];
  const keys: string[] = [];
  for (const link of [...linksIn(allText), ...fileLinks.filter((l) => /^https?:/i.test(l))]) {
    const key = addressKey(link);
    // "…/in/name" and "…/in/name-12ab?ref=x" are one address; "…/user" and "…/user/project" are two.
    const sameAddress = (shorter: string, longer: string) => longer.startsWith(shorter) && !longer.slice(shorter.length).startsWith("/");
    if (keys.some((known) => sameAddress(known, key) || sameAddress(key, known))) continue;
    keys.push(key);
    links.push({ url: link, kind: linkKindOf(link) });
  }

  const found = nameOf(near, jobTitles);
  return {
    name: found?.name ?? null,
    nameStandsOut: Boolean(found && (found.line.bold || found.line.size > Math.min(...near.map((l) => l.size)))),
    headline: headlineOf(top, found?.line ?? null, found?.name ?? null, now),
    emails,
    phones,
    links,
    location: locationOf(near, now),
  };
}
