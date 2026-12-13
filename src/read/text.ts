import { lineFromParts, normalizeText, withColumnRight, type Line, type ReadDocument } from "./line.js";

/**
 * Reads plain text (a .txt résumé, or text copied out of another tool) as lines. Plain text has no sizes or fonts, so
 * every line gets the same size; leading spaces become an indent and runs of three or more spaces or a tab split a line
 * into parts, as a right-aligned date would be in a PDF.
 */

/** The size every plain-text line is given: any value works, as only sizes relative to each other matter. */
const TEXT_SIZE = 10;
/** How wide one character is taken to be, in points, so indents and line ends can be compared like a PDF's. */
const CHARACTER_WIDTH = TEXT_SIZE * 0.5;

export function readText(text: string): ReadDocument {
  const lines: Line[] = [];
  let blankLinesAbove = 0;
  // normalizeText also drops a byte-order mark at the start.
  for (const raw of normalizeText(text).split(/\r?\n|\r/)) {
    const expanded = raw.replace(/\t/g, "    ");
    if (!expanded.trim()) {
      blankLinesAbove++;
      continue;
    }
    const parts: { text: string; left: number; right: number }[] = [];
    for (const match of expanded.matchAll(/\S+(?: {1,2}\S+)*/g)) {
      parts.push({ text: match[0], left: match.index * CHARACTER_WIDTH, right: (match.index + match[0].length) * CHARACTER_WIDTH });
    }
    const line = lineFromParts(parts, { size: TEXT_SIZE, bold: false, gapAbove: blankLinesAbove, page: 1, column: 0, styleHeading: false });
    if (line) lines.push(line);
    blankLinesAbove = 0;
  }
  return { lines: withColumnRight(lines), pages: 1, twoColumnPages: [], links: [], warnings: [] };
}
