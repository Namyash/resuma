/** Small text helpers every extractor shares. */

/** A list marker at the start of a line: a bullet symbol, or a dash, star or "o" followed by a space. */
const BULLET = /^(?:[•·▪▫◦●○■□►▸▹➢➤✓✔✗❖◆◇⁃∙‣⦿⦾※→]\s*|[-–—*+>]\s+|o\s+(?=\p{Lu}))/u;

export const isBullet = (text: string): boolean => BULLET.test(text.trimStart());
export const withoutBullet = (text: string): string => text.trimStart().replace(BULLET, "").trim();
/** How many words a text has: separators standing alone ("|", "/", "–") are not words. */
export const wordCount = (text: string): number => text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;

/** Whether text has letters and none of them is lower case ("WORK EXPERIENCE"). */
export const isAllCaps = (text: string): boolean => /\p{L}/u.test(text) && !/\p{Ll}/u.test(text);

/** "Group name: value": a label of a few words at the start of a line, then a colon. */
export const LABEL = /^([^:,|•]{1,40}?)\s*[:：]\s*/u;
/** Whether a line is "Label: value" (a short label followed by something). */
export const isLabelLine = (text: string): boolean => /^[^:,|•]{1,30}[:：]\s*\S/u.test(text);

/** Cuts text to at most `max` characters, at a space when one is near. */
export function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.7 ? cut.slice(0, space) : cut).trimEnd();
}

/**
 * Trims spaces and the separators a piece of a line is left with ("Engineer –", "| Company", "Company ."). A full stop
 * right after a word stays ("Acme Inc.").
 */
export const trimSeparators = (text: string): string =>
  text
    .replace(/^[\s|,;:–—\-•·]+|[\s|,;:–—\-•·]+$/gu, "")
    .replace(/\s+\.$/u, "")
    .replace(/^\(\s*\)$/, "");

/**
 * Joins the lines of one paragraph or list entry. A word broken with a hyphen at a line's end is put back together:
 * "commun-" + "ication" gives "communication", while "Cross-" + "Functional" keeps its hyphen ("Cross-Functional").
 */
export function joinWrapped(texts: readonly string[], separator = " "): string {
  let joined = "";
  for (const raw of texts) {
    const text = raw.trim();
    if (!text) continue;
    if (!joined) joined = text;
    else if (/\p{L}-$/u.test(joined)) joined = /^\p{Ll}/u.test(text) ? joined.slice(0, -1) + text : joined + text;
    else joined += separator + text;
  }
  return joined;
}

/** Splits at any of the given one-character separators, except inside brackets ("Python (NumPy, pandas)" stays one piece). */
export function splitOutsideBrackets(text: string, separators: string): string[] {
  const pieces: string[] = [];
  let depth = 0;
  let piece = "";
  for (const char of text) {
    if (char === "(" || char === "[") depth++;
    else if ((char === ")" || char === "]") && depth > 0) depth--;
    if (depth === 0 && separators.includes(char)) {
      pieces.push(piece);
      piece = "";
    } else piece += char;
  }
  pieces.push(piece);
  return pieces;
}

/** Lower case, accents kept, everything but letters and digits turned into single spaces: for comparing two texts. */
export const comparable = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Distinct values in order, compared case-insensitively (the first spelling is kept). */
export function distinct(values: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const value of values) {
    const key = comparable(value);
    if (key && !seen.has(key)) seen.set(key, value);
  }
  return [...seen.values()];
}
