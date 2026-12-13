import type { Line } from "../read/line.js";
import { isBullet, joinWrapped, LABEL, withoutBullet } from "./text.js";

/** Turns the lines of a list section (skills, certifications, languages…) into its items, wrapped lines joined back. */

/** Only a line at least this long can have been wrapped at the right edge (in a list of one item per line, no line is). */
const WRAP_MIN_CHARS = 40;
/** Text sizes closer than this many points are the same font size (PDF sizes carry rounding noise). */
const SAME_SIZE_POINTS = 0.5;
/** Left edges closer than this many points line up. */
const SAME_EDGE_POINTS = 1;

/**
 * Whether a line carries on the line above (an item wrapped at the edge of its column): the line above reached its
 * column's right edge, stops mid-list (",", "&", "and"…) or leaves a bracket open, or this line starts in lower case.
 * A bullet or a "Label:" always starts a new item.
 */
export function continuesLine(above: Line, line: Line): boolean {
  const text = withoutBullet(line.text);
  if (isBullet(line.text) || LABEL.test(text)) return false;
  // Wrapped text keeps its font: a line in another size starts something new (a heading after a description).
  if (Math.abs(line.size - above.size) > SAME_SIZE_POINTS) return false;
  // Letter width from the first piece alone: a gap before a piece pushed to the right (a city, a date) is not letters.
  const firstPart = line.parts[0] ?? line;
  const letterWidth = (firstPart.right - firstPart.left) / Math.max(firstPart.text.length, 1);
  const firstWordWidth = ((text.split(/\s+/)[0]?.length ?? 0) + 1) * letterWidth;
  // A line split into pieces ends at a piece pushed to the right (a date), not at a word wrapped by the edge.
  // Wrapped text goes back to its line's margin or further right; a line starting left of the one above begins something new.
  const startsLeftOfAbove = line.left < above.left - SAME_EDGE_POINTS;
  const wrapped = !startsLeftOfAbove && above.parts.length === 1 && above.text.length >= WRAP_MIN_CHARS && above.right + firstWordWidth >= above.columnRight;
  const opened = (above.text.match(/\(/g)?.length ?? 0) > (above.text.match(/\)/g)?.length ?? 0);
  return wrapped || opened || /(?:[,&/(+-]|\band|\bor)$/i.test(above.text.trim()) || /^[\p{Ll}(]/u.test(text);
}

/**
 * The lines with each wrapped continuation folded into the line above it, so a name broken at the column's edge is read
 * whole ("…Riverside Community" + "College, 2012").
 */
export function joinWrappedLines(lines: readonly Line[]): Line[] {
  const joined: Line[] = [];
  for (const line of lines) {
    const previous = joined.at(-1);
    if (!previous || !continuesLine(previous, line)) {
      joined.push(line);
      continue;
    }
    const [first, ...rest] = line.parts;
    const lastPart = previous.parts.at(-1)!;
    const parts = [...previous.parts.slice(0, -1), { ...lastPart, text: joinWrapped([lastPart.text, first?.text ?? ""]), right: first?.right ?? lastPart.right }, ...rest];
    joined[joined.length - 1] = { ...previous, parts, text: parts.map((part) => part.text).join(" | "), right: Math.max(previous.right, line.right) };
  }
  return joined;
}

/** The items of a list: one per bullet or line, wrapped lines joined back, bullets removed. Pieces across a line are joined with ", ". */
export function listItems(lines: readonly Line[]): string[] {
  const items: string[][] = [];
  for (const [index, line] of lines.entries()) {
    const text = withoutBullet(line.parts.map((part) => part.text).join(", "));
    if (!text) continue;
    const above = lines[index - 1];
    const item = items.at(-1);
    if (item && above && continuesLine(above, line)) item.push(text);
    else items.push([text]);
  }
  return items.map((item) => joinWrapped(item));
}
