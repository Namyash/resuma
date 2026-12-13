import { readFile } from "node:fs/promises";
import { bytesOfData, parseResumeWith } from "./parse.js";
import { nodePdfEngine } from "./read/pdf-node.js";
import type { ParseOptions, ResumeResult } from "./types.js";

/** A résumé for Node: a file path, or the file's bytes (a Buffer, Uint8Array or ArrayBuffer). */
export type ResumeInput = string | Uint8Array | ArrayBuffer;

/**
 * Parses a résumé. `input` is a file path, or the file's bytes (a Buffer, Uint8Array or ArrayBuffer) of a PDF, DOCX or
 * plain-text file. Never rejects: a file that cannot be read gives an empty result with the reason in
 * `diagnostics.warnings`.
 */
export function parseResume(input: ResumeInput, options: ParseOptions = {}): Promise<ResumeResult> {
  const readInput = async () => (typeof input === "string" ? new Uint8Array(await readFile(input)) : bytesOfData(input));
  return parseResumeWith(nodePdfEngine, readInput, options);
}
