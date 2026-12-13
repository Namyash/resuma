import type { Pdfjs, PdfEngine } from "./pdf.js";

/**
 * The PDF reader as a browser loads it, through the page's bundler. Its worker code is imported into the page itself
 * (pdfjs runs it on the main thread when `globalThis.pdfjsWorker` is set), so there is no separate worker file to host
 * and no extra request. Reading a résumé's text takes well under a second, so the page stays responsive enough.
 * No character maps or standard fonts are fetched: text is read from the PDF alone, nothing leaves the page.
 */

let reader: Promise<Pdfjs> | null = null;

async function loadReader(): Promise<Pdfjs> {
  const scope = globalThis as { pdfjsWorker?: unknown };
  if (!scope.pdfjsWorker) scope.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  return import("pdfjs-dist/legacy/build/pdf.mjs");
}

export const browserPdfEngine: PdfEngine = {
  load: () => (reader ??= loadReader()),
  assets: () => ({}),
};
