/**
 * resuma-parser for browsers: the same parser, reading a résumé the page already has (a dropped or chosen file, or its bytes).
 * Everything runs in the page; nothing is sent anywhere. Bundlers pick this file automatically through the package's
 * "browser" export, or import it as "resuma-parser/browser".
 *
 * @example
 * import { parseResume } from "resuma-parser/browser";
 * input.addEventListener("change", async () => {
 *   const resume = await parseResume(input.files[0]);
 *   console.log(resume.name, resume.experience[0]?.title);
 * });
 */
import { bytesOfData, parseResumeWith } from "./parse.js";
import { browserPdfEngine } from "./read/pdf-browser.js";
import type { ParseOptions, ResumeResult } from "./types.js";

/** A résumé in a browser: a File or Blob (from a file input or a drop), or the file's bytes. */
export type ResumeInput = Blob | Uint8Array | ArrayBuffer;

/**
 * Parses a résumé: a File or Blob, or the bytes of a PDF, DOCX or plain-text file. Never rejects: a file that cannot be
 * read gives an empty result with the reason in `diagnostics.warnings`.
 */
export function parseResume(input: ResumeInput, options: ParseOptions = {}): Promise<ResumeResult> {
  const readInput = async () => (typeof Blob !== "undefined" && input instanceof Blob ? new Uint8Array(await input.arrayBuffer()) : bytesOfData(input));
  return parseResumeWith(browserPdfEngine, readInput, options);
}

export { parseResumeText } from "./parse.js";
export { matchResume, parseJobDescription, type JobDescription, type JobInput, type MatchOptions, type MatchPart, type MatchResult } from "./match.js";
export type {
  Certification,
  Diagnostics,
  Education,
  EducationLevel,
  Experience,
  FieldConfidence,
  Language,
  LinkKind,
  ParseOptions,
  Project,
  ResumeDate,
  ResumeLink,
  ResumeResult,
  ResumeSection,
  SectionKind,
  Skill,
  SourceFormat,
} from "./types.js";
