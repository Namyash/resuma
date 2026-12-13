import type { Line } from "../../src/read/line.js";
import { readText } from "../../src/read/text.js";

/**
 * Lines for extractor tests, written as plain text: leading spaces indent a line, and three or more spaces split it into
 * pieces (as a right-aligned date would be in a PDF).
 */
export const linesOf = (text: string): Line[] => readText(text.replace(/^\n/, "")).lines;

/** The same lines, with the given lines marked bold (by index). */
export function withBold(lines: Line[], boldIndexes: readonly number[]): Line[] {
  return lines.map((line, index) => (boldIndexes.includes(index) ? { ...line, bold: true } : line));
}

/** A fixed "today" so durations and "current" jobs give the same numbers on every run. */
export const NOW = new Date("2026-06-15T00:00:00Z");
