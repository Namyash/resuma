import { createRequire } from "node:module";
import path from "node:path";
import type { Pdfjs, PdfEngine } from "./pdf.js";

/** The PDF reader as Node loads it: from its package folder, with its character maps and standard fonts on disk. */

let reader: Promise<Pdfjs> | null = null;

/** The reader's own folder: its character maps and standard fonts are read from there. */
function pdfjsFolder(): string {
  const require = createRequire(import.meta.url);
  return path.dirname(require.resolve("pdfjs-dist/package.json")).replaceAll("\\", "/");
}

export const nodePdfEngine: PdfEngine = {
  load: () => (reader ??= import("pdfjs-dist/legacy/build/pdf.mjs")),
  assets: () => {
    const folder = pdfjsFolder();
    return { cMapUrl: `${folder}/cmaps/`, standardFontDataUrl: `${folder}/standard_fonts/` };
  },
};
