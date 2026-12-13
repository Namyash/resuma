import { createRequire } from "node:module";
import path from "node:path";
import { lineFromParts, normalizeText, withColumnRight, type Line, type LinePart, type ReadDocument } from "./line.js";

/**
 * Reads a PDF's text as positioned lines with pdfjs-dist (Mozilla's PDF reader, Apache-2.0). Text only: nothing is drawn,
 * no script in the PDF runs, nothing is fetched. Each piece of text keeps its place on the page, so lines, two-column
 * pages and dates pushed to the right edge are rebuilt as a reader sees them instead of read as one flat stream.
 */

/** Two pieces of text are on one line when their baselines are closer than this share of the larger text size (a raised "th" stays on its line). */
const SAME_LINE_SHARE = 0.5;
/**
 * Text at least this many times larger than its neighbour is a different line unless the baselines nearly meet: a big
 * name with a small tagline tucked under it is two lines, while a raised "th" (a little smaller) stays on its line.
 */
const DIFFERENT_LINE_SIZE_RATIO = 2;
/** A gap wider than this share of the text size is a space between two words. */
const WORD_GAP_SHARE = 0.12;
/** A gap wider than this many text sizes splits a line into parts. */
const PART_GAP_SIZES = 2.5;
/** The narrowest gap, in points, that can separate two columns of text… */
const MIN_COLUMN_GAP_POINTS = 12;
/** …when each column holds at least this share of the page's letters… */
const MIN_COLUMN_SHARE = 0.15;
/** …and no more than this share runs across the gap (a heading with the name and contact details over both columns). */
const MAX_ACROSS_SHARE = 0.1;
/** Columns are looked for between these shares of the page width (a sidebar is rarely narrower than a fifth of the page). */
const COLUMN_SEARCH_FROM = 0.15;
const COLUMN_SEARCH_TO = 0.85;
/** Words in a font's name that mean its letters are bold. */
const BOLD_FONT_NAME = /bold|black|heavy|semibold|demibold|extrabold|[-,]bd\b/i;

type Pdfjs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjs: Promise<Pdfjs> | null = null;
/** The PDF reader is loaded on the first PDF only, so importing this library stays cheap. */
const loadPdfjs = () => (pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs"));

/** The reader's own folder: its character maps and standard fonts are read from there (the paths must end with "/"). */
function pdfjsFolder(): string {
  const require = createRequire(import.meta.url);
  return path.dirname(require.resolve("pdfjs-dist/package.json")).replaceAll("\\", "/");
}

/** One piece of text as the PDF places it: `x`, `y` (its baseline) from the page's bottom-left corner, in points. */
interface TextPiece {
  x: number;
  y: number;
  width: number;
  size: number;
  bold: boolean;
  text: string;
}

/** The page's pieces of upright text. Turned text (a watermark, a label written sideways) is left out. */
function piecesOf(items: readonly unknown[], boldFonts: ReadonlySet<string>): TextPiece[] {
  const pieces: TextPiece[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object" || !("str" in item) || !("transform" in item)) continue;
    const { str, transform, width, height, fontName } = item as { str: string; transform: number[]; width: number; height: number; fontName?: string };
    const text = normalizeText(str);
    const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = transform;
    if (!text.trim()) {
      // Some PDFs write a space as its own piece and start the next word right on it: the space is kept on the word before.
      const previous = pieces.at(-1);
      if (text && previous && Math.abs(previous.y - y) < previous.size * SAME_LINE_SHARE && !/\s$/.test(previous.text)) previous.text += " ";
      continue;
    }
    if (Math.abs(b) + Math.abs(c) > 0.05 * (Math.abs(a) + Math.abs(d))) continue;
    const size = Math.abs(d) || height;
    if (size > 0) pieces.push({ x, y, width, size, bold: Boolean(fontName && boldFonts.has(fontName)), text });
  }
  return pieces;
}

/**
 * Where a page splits into two columns, as the x of the gap between them; null for a page in one column. A gap counts
 * only when both sides hold a fair share of the text and almost nothing runs across it: a body line across the page, or
 * dates pushed to the right edge (too little text on their own), keep a page in one column.
 */
function columnGapOf(pieces: readonly TextPiece[], pageLeft: number, pageRight: number): number | null {
  const letters = pieces.reduce((sum, p) => sum + p.text.length, 0);
  const width = pageRight - pageLeft;
  let best: { x: number; across: number } | null = null;
  for (let from = pageLeft + width * COLUMN_SEARCH_FROM; from + MIN_COLUMN_GAP_POINTS <= pageLeft + width * COLUMN_SEARCH_TO; from += 1) {
    const to = from + MIN_COLUMN_GAP_POINTS;
    let left = 0;
    let right = 0;
    let across = 0;
    for (const p of pieces) {
      if (p.x + p.width <= from) left += p.text.length;
      else if (p.x >= to) right += p.text.length;
      else across += p.text.length;
    }
    if (left < letters * MIN_COLUMN_SHARE || right < letters * MIN_COLUMN_SHARE || across > letters * MAX_ACROSS_SHARE) continue;
    if (!best || across < best.across) best = { x: from + MIN_COLUMN_GAP_POINTS / 2, across };
  }
  return best?.x ?? null;
}

/** Puts pieces that share a baseline into lines, top to bottom; within a line, left to right, split into parts at wide gaps. */
function linesOf(pieces: readonly TextPiece[], page: number, column: Line["column"]): Line[] {
  const rows: { y: number; size: number; pieces: TextPiece[] }[] = [];
  for (const piece of [...pieces].sort((p, q) => q.y - p.y || p.x - q.x)) {
    const row = rows.at(-1);
    const sizes = row ? [row.size, piece.size] : [];
    const verySizesApart = row !== undefined && Math.max(...sizes) > DIFFERENT_LINE_SIZE_RATIO * Math.min(...sizes);
    // Baselines are compared against the larger size, or the smaller one when the sizes are far apart.
    const closeEnough = row !== undefined && Math.abs(row.y - piece.y) <= SAME_LINE_SHARE * (verySizesApart ? Math.min(...sizes) : Math.max(...sizes));
    if (row && closeEnough) {
      row.pieces.push(piece);
      // The line's baseline is its largest text's: a raised "th" read first does not move it.
      if (piece.size > row.size) Object.assign(row, { y: piece.y, size: piece.size });
    } else rows.push({ y: piece.y, size: piece.size, pieces: [piece] });
  }
  const lines: Line[] = [];
  let previousY: number | null = null;
  for (const row of rows) {
    const ordered = row.pieces.sort((p, q) => p.x - q.x);
    const parts: LinePart[] = [];
    let part: LinePart | null = null;
    let previous: TextPiece | null = null;
    let boldLetters = 0;
    let letters = 0;
    for (const piece of ordered) {
      // Some PDFs draw a word twice, a little apart, to make it look bold: the copy is skipped.
      if (previous && piece.text === previous.text && Math.abs(piece.x - previous.x) < 1) continue;
      letters += piece.text.trim().length;
      if (piece.bold) boldLetters += piece.text.trim().length;
      const gap = part ? piece.x - part.right : 0;
      if (!part || gap > PART_GAP_SIZES * row.size) {
        if (part) parts.push(part);
        part = { text: piece.text, left: piece.x, right: piece.x + piece.width };
      } else {
        if (gap > WORD_GAP_SHARE * piece.size && !/\s$/.test(part.text) && !/^\s/.test(piece.text)) part.text += " ";
        part.text += piece.text;
        part.right = Math.max(part.right, piece.x + piece.width);
      }
      previous = piece;
    }
    if (part) parts.push(part);
    const gapAbove = previousY === null ? 0 : Math.max(0, (previousY - row.y - row.size) / row.size);
    const line = lineFromParts(parts, { size: row.size, bold: letters > 0 && boldLetters / letters > 0.5, gapAbove, page, column, styleHeading: false });
    if (line) {
      lines.push(line);
      previousY = row.y;
    }
  }
  return lines;
}

/** A line's text with numbers and spacing evened out, so "Name · Résumé · 1" and "Name · Résumé · 2" read alike. */
const furnitureKey = (line: Line) => line.text.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();

/**
 * The lines without running headers and footers: a line at the top or bottom of its page (or across both columns of a
 * two-column page) whose text, numbers aside, opens or closes nearly every page ("date · name · Résumé · 2"). Such a
 * line is page furniture, not content, and would otherwise be read as part of the section it falls in.
 */
function withoutPageFurniture(lines: readonly Line[], pageCount: number): Line[] {
  if (pageCount < 2) return [...lines];
  const edgeLines = new Set<Line>();
  for (let page = 1; page <= pageCount; page++) {
    const onPage = lines.filter((line) => line.page === page);
    const edges = [onPage[0], onPage.at(-1), ...onPage.filter((line) => line.column === 0 && onPage.some((other) => other.column !== 0))];
    for (const line of edges) if (line) edgeLines.add(line);
  }
  const pagesOfKey = new Map<string, Set<number>>();
  for (const line of edgeLines) {
    const key = furnitureKey(line);
    if (!/\p{L}/u.test(key)) continue;
    pagesOfKey.set(key, (pagesOfKey.get(key) ?? new Set()).add(line.page));
  }
  // On every page, or every page but one (a first page that carries the name instead).
  const isFurniture = (line: Line) => edgeLines.has(line) && (pagesOfKey.get(furnitureKey(line))?.size ?? 0) >= Math.max(2, pageCount - 1);
  return lines.filter((line) => !isFurniture(line));
}

/** The names of the page's bold fonts, from the font names the PDF gives ("ABCDEF+Calibri-Bold"). */
async function boldFontsOf(page: import("pdfjs-dist/legacy/build/pdf.mjs").PDFPageProxy, fontIds: readonly string[]): Promise<Set<string>> {
  const bold = new Set<string>();
  if (!fontIds.length) return bold;
  // The fonts' details are only loaded once the page's drawing instructions have been read.
  await page.getOperatorList();
  for (const id of fontIds) {
    try {
      const font = page.commonObjs.get(id) as { name?: unknown; bold?: unknown; black?: unknown } | null;
      if (font && (font.bold === true || font.black === true || (typeof font.name === "string" && BOLD_FONT_NAME.test(font.name)))) bold.add(id);
    } catch {
      // A font the reader could not load: its text simply counts as not bold.
    }
  }
  return bold;
}

/** The web, e-mail and phone addresses the page's links point to (a "LinkedIn" word linked to a profile). */
async function linkTargetsOf(page: import("pdfjs-dist/legacy/build/pdf.mjs").PDFPageProxy): Promise<string[]> {
  try {
    const annotations = (await page.getAnnotations()) as { subtype?: unknown; url?: unknown; unsafeUrl?: unknown }[];
    return annotations
      .filter((annotation) => annotation.subtype === "Link")
      .map((annotation) => (typeof annotation.url === "string" ? annotation.url : typeof annotation.unsafeUrl === "string" ? annotation.unsafeUrl : ""))
      .filter((url) => /^(?:https?|mailto|tel):/i.test(url));
  } catch {
    return []; // Damaged annotations only cost the links, never the text.
  }
}

export interface PdfReadOptions {
  maxPages: number;
  timeoutMs: number;
}

/**
 * The PDF's lines, page by page. Throws when the file is not a PDF the reader can open, or takes longer than `timeoutMs`.
 * A page in two columns gives the text across both first (usually the name and contact details), then the left column,
 * then the right one.
 */
export async function readPdf(data: Uint8Array, options: PdfReadOptions): Promise<ReadDocument> {
  const reader = await loadPdfjs();
  const folder = pdfjsFolder();
  const task = reader.getDocument({
    // A copy: the reader may take over the buffer it is given, and the caller's bytes must stay usable.
    data: new Uint8Array(data),
    verbosity: reader.VerbosityLevel.ERRORS,
    useSystemFonts: false,
    disableFontFace: true,
    fontExtraProperties: true,
    isOffscreenCanvasSupported: false,
    cMapUrl: `${folder}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${folder}/standard_fonts/`,
  });
  // Stopping the task makes every read still waiting fail, which ends this function with an error.
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void task.destroy();
  }, options.timeoutMs);
  try {
    const document = await task.promise;
    const lines: Line[] = [];
    const twoColumnPages: number[] = [];
    const links: string[] = [];
    const warnings: string[] = [];
    const pagesRead = Math.min(document.numPages, options.maxPages);
    if (document.numPages > pagesRead) warnings.push(`Only the first ${pagesRead} of ${document.numPages} pages were read.`);
    for (let number = 1; number <= pagesRead; number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      const boldFonts = await boldFontsOf(page, Object.keys(content.styles));
      const pieces = piecesOf(content.items, boldFonts);
      links.push(...(await linkTargetsOf(page)));
      const [pageLeft = 0, , pageRight = 0] = page.view;
      const gap = columnGapOf(pieces, pageLeft, pageRight);
      if (gap === null) {
        lines.push(...linesOf(pieces, number, 0));
        continue;
      }
      twoColumnPages.push(number);
      const half = MIN_COLUMN_GAP_POINTS / 2;
      lines.push(
        ...linesOf(pieces.filter((p) => p.x + p.width > gap - half && p.x < gap + half), number, 0),
        ...linesOf(pieces.filter((p) => p.x + p.width <= gap - half), number, 1),
        ...linesOf(pieces.filter((p) => p.x >= gap + half), number, 2),
      );
    }
    return { lines: withColumnRight(withoutPageFurniture(lines, pagesRead)), pages: document.numPages, twoColumnPages, links: [...new Set(links)], warnings };
  } catch (error) {
    if (timedOut) throw new Error(`Reading the PDF took longer than ${options.timeoutMs} ms.`);
    throw error;
  } finally {
    clearTimeout(timer);
    await task.destroy();
  }
}
