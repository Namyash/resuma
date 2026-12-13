import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

/**
 * Builds small synthetic PDFs for the tests, with text placed exactly where a test wants it. No real résumé is used
 * anywhere in the test suite.
 */

export interface PdfText {
  text: string;
  /** Points from the page's left edge. */
  x: number;
  /** Points from the page's top edge (converted to PDF's bottom-up coordinates here). */
  top: number;
  size?: number;
  bold?: boolean;
  /** Draw the text so that it ends at `x` instead of starting there (a right-aligned date). */
  alignRight?: boolean;
}

export const PAGE_WIDTH = 612;
export const PAGE_HEIGHT = 792;

/** A PDF with one page per array of texts. Standard fonts only, so the text must be plain Latin-1. */
export async function makePdf(pages: PdfText[][]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const texts of pages) {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    for (const item of texts) {
      const font = item.bold ? bold : regular;
      const size = item.size ?? 10;
      const x = item.alignRight ? item.x - font.widthOfTextAtSize(item.text, size) : item.x;
      page.drawText(item.text, { x, y: PAGE_HEIGHT - item.top, size, font, color: rgb(0, 0, 0) });
    }
  }
  return pdf.save();
}

/**
 * Lays out lines top to bottom from `top`, `gap` points apart, all starting at `x`. A line given as [left, right] puts
 * the right text against the right margin (a right-aligned date).
 */
export function column(lines: (string | [string, string] | { text: string; size?: number; bold?: boolean; indent?: number })[], options: { x?: number; top?: number; gap?: number; rightMargin?: number } = {}): PdfText[] {
  const { x = 50, top = 60, gap = 14, rightMargin = PAGE_WIDTH - 50 } = options;
  const texts: PdfText[] = [];
  lines.forEach((entry, index) => {
    const lineTop = top + index * gap;
    if (typeof entry === "string") texts.push({ text: entry, x, top: lineTop });
    else if (Array.isArray(entry)) {
      texts.push({ text: entry[0], x, top: lineTop });
      texts.push({ text: entry[1], x: rightMargin, top: lineTop, alignRight: true });
    } else texts.push({ text: entry.text, x: x + (entry.indent ?? 0), top: lineTop, size: entry.size, bold: entry.bold });
  });
  return texts;
}
