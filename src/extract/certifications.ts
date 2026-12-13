import type { Line } from "../read/line.js";
import type { Certification } from "../types.js";
import { datesIn } from "./dates.js";
import { listItems } from "./lists.js";
import { shorten, trimSeparators, wordCount } from "./text.js";

/** Reads a certifications list: one item per bullet or line, split into the certificate, who issued it and its date. */

const MAX_NAME = 200;
/** An item ending with a full stop and longer than this is a sentence about a certificate, not a certificate's name. */
const SENTENCE_MIN_WORDS = 8;
/** An issuer is a few words; a longer second piece is a description. */
const ISSUER_MAX_WORDS = 8;
/** "Issued by X", "from X": the words that name who issued a certificate. */
const ISSUED_BY = /\s+(?:issued\s+by|by|from|through|via)\s+(.+)$/i;
/** How long a course took, in brackets ("(8 Months)", "(40 hrs)"): not part of its name or issuer. */
const DURATION_NOTE = /\(\s*\d+(?:\.\d+)?\s*\+?\s*(?:months?|weeks?|days?|hours?|hrs?|years?|yrs?)\s*\)/giu;
/** Where a certificate's name and its issuer are separated. */
const CERTIFICATE_SEPARATOR = /\s+[|–—-]\s+|\s*\|\s*|,\s+(?=\p{Lu})/u;

export function certificationsOf(sectionLines: readonly Line[], now: Date): Certification[] {
  if (!sectionLines.length) return [];
  return listItems(sectionLines).flatMap((item) => {
    // A sentence under a certificate ("Topics: problem solving, …, and testing.") describes it; it is not one.
    if (/[.!?]$/.test(item) && wordCount(item) > SENTENCE_MIN_WORDS) return [];
    const date = datesIn(item, now).at(-1) ?? null;
    let text = item;
    if (date) text = text.replace(date.text, " ");
    text = text.replace(DURATION_NOTE, " ").replace(/\(\s*\)/g, " ").replace(/\b(?:issued|obtained|completed|valid until|expires?)\b\s*[:：]?\s*$/i, "").replace(/\s+/g, " ").trim();
    const issuedBy = text.match(ISSUED_BY);
    const pieces = (issuedBy ? [text.slice(0, issuedBy.index), issuedBy[1]!] : text.split(CERTIFICATE_SEPARATOR)).map(trimSeparators).filter(Boolean);
    const name = pieces[0];
    if (!name || !/\p{L}/u.test(name)) return [];
    const issuer = pieces[1] && wordCount(pieces[1]) <= ISSUER_MAX_WORDS ? pieces[1] : null;
    return [{ name: shorten(name, MAX_NAME), issuer, date }];
  });
}
