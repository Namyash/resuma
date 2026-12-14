import { defineConfig } from "tsup";

/**
 * The demo page for GitHub Pages: the browser build with everything it needs (pdfjs included) bundled into site-dist/,
 * next to the page's own files from site/public/. The PDF reader is split into its own files and loaded on the first
 * PDF only, so the page opens fast. Build with `npm run build:site`.
 */
export default defineConfig({
  entry: { "resuma-parser": "src/browser.ts" },
  outDir: "site-dist",
  publicDir: "site/public",
  format: ["esm"],
  platform: "browser",
  target: "es2022",
  splitting: true,
  minify: true,
  noExternal: [/.*/],
  clean: true,
  dts: false,
  sourcemap: false,
});
