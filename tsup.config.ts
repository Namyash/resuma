import { defineConfig } from "tsup";

export default defineConfig([
  {
    // The library: an ES module and a CommonJS build, each with its type declarations.
    entry: { index: "src/index.ts" },
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    clean: true,
    target: "node22",
    platform: "node",
    // CommonJS has no import.meta.url; the PDF reader needs it to find pdfjs-dist's font files.
    shims: true,
  },
  {
    // The browser build: the same parser for web pages (files come from the page, PDFs are read in it). pdfjs-dist stays
    // a dependency for the page's own bundler to include.
    entry: { browser: "src/browser.ts" },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    target: "es2022",
    platform: "browser",
  },
  {
    // The command-line tool: ES module only, with the "#!" line so `npx resuma-parser` can run it.
    entry: { cli: "src/cli.ts" },
    format: ["esm"],
    target: "node22",
    platform: "node",
    banner: { js: "#!/usr/bin/env node" },
  },
]);
