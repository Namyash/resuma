import { certificationsOf } from "./extract/certifications.js";
import { contactOf, type Contact } from "./extract/contact.js";
import { yearsCovered } from "./extract/dates.js";
import { educationOf } from "./extract/education.js";
import { experienceOf } from "./extract/experience.js";
import { languagesOf } from "./extract/languages.js";
import { projectsOf } from "./extract/projects.js";
import { bodyTextSize, sectionsOf, type Section } from "./extract/sections.js";
import { skillsOf } from "./extract/skills.js";
import { comparable, joinWrapped, wordCount } from "./extract/text.js";
import { readDocx } from "./read/docx.js";
import type { Line, ReadDocument } from "./read/line.js";
import { readPdf, type PdfEngine } from "./read/pdf.js";
import { readText } from "./read/text.js";
import type { FieldConfidence, ParseOptions, ResumeResult, SectionKind, SourceFormat } from "./types.js";

/**
 * Parses a résumé into structured data: reads the file into positioned lines (PDF, DOCX or plain text), splits the lines
 * into sections, and runs each section's extractor. It never throws for a bad file: anything it cannot read becomes a
 * warning in `diagnostics.warnings` and the field stays empty.
 */

const DEFAULT_MAX_PAGES = 10;
const DEFAULT_TIMEOUT_MS = 20_000;
/** A document with fewer letters than this has no real text (a scanned page or a photo of a résumé). */
const MIN_TEXT_LETTERS = 20;
/** With no headings at all, the name and contact details are looked for in this many first lines. */
const TOP_LINES_WITHOUT_HEADINGS = 15;
/** A line of the top with at least this many words is a summary paragraph rather than a name or contact line. */
const SUMMARY_MIN_WORDS = 12;

/** The file type from its first bytes (and, for plain text, from it being readable text). */
function formatOf(bytes: Uint8Array): { format: SourceFormat | null; warning: string | null } {
  // Byte by byte, so binary signatures ("PK", "ÐÏ") read the same on every platform.
  const head = String.fromCharCode(...bytes.subarray(0, 1024));
  if (head.includes("%PDF-")) return { format: "pdf", warning: null };
  if (head.startsWith("PK\u0003\u0004")) return { format: "docx", warning: null };
  if (head.startsWith("ÐÏ\u0011à")) return { format: null, warning: "Old Word .doc files are not supported: save the file as .docx or PDF." };
  if (head.startsWith("{\\rtf")) return { format: null, warning: "RTF files are not supported: save the file as .docx or PDF." };
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, 64 * 1024));
    // Readable text has almost no control characters besides line breaks and tabs.
    const control = text.match(/[\u0000-\u0008\u000e-\u001f]/g)?.length ?? 0;
    if (control <= text.length * 0.01) return { format: "text", warning: null };
  } catch {
    // Not UTF-8: not a text file this parser can read.
  }
  return { format: null, warning: "Unknown file type: expected a PDF, a DOCX or plain text." };
}

/** An empty result, to which what could be read is added. */
function emptyResult(format: SourceFormat | null, warnings: string[]): ResumeResult {
  return {
    name: null,
    headline: null,
    emails: [],
    phones: [],
    links: [],
    location: null,
    summary: null,
    skills: [],
    experience: [],
    totalExperienceYears: null,
    education: [],
    projects: [],
    certifications: [],
    languages: [],
    sections: [],
    text: "",
    diagnostics: {
      format,
      pages: 0,
      lineCount: 0,
      twoColumnPages: [],
      bodyTextSize: null,
      confidence: { name: 0, contact: 0, experience: 0, education: 0, skills: 0, overall: 0 },
      warnings,
      elapsedMs: 0,
    },
  };
}

/** Runs one extractor; a failure becomes a warning and the fallback value, so one odd section never loses the rest. */
function guarded<T>(what: string, warnings: string[], fallback: T, extract: () => T): T {
  try {
    return extract();
  } catch (error) {
    warnings.push(`Could not read the ${what}: ${error instanceof Error ? error.message : String(error)}`);
    return fallback;
  }
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const average = (values: readonly number[]) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0);

/** How sure each field is, from the signals it was found by (see `FieldConfidence`). */
function confidenceOf(result: ResumeResult, contact: Contact, skillSections: number): FieldConfidence {
  const name = contact.name ? (contact.nameStandsOut ? 0.9 : 0.6) : 0;
  const contactScore = Math.min(1, (result.emails.length ? 0.5 : 0) + (result.phones.length ? 0.3 : 0) + (result.links.length || result.location ? 0.2 : 0));
  const experience = average(result.experience.map((job) => (job.title ? 0.4 : 0) + (job.startDate ? 0.4 : 0) + (job.company ? 0.2 : 0)));
  const education = average(result.education.map((entry) => (entry.degree ? 0.4 : 0) + (entry.institution ? 0.4 : 0) + (entry.endDate || entry.startDate ? 0.2 : 0)));
  const skills = result.skills.length ? (skillSections > 0 && result.skills.length >= 3 ? 0.9 : 0.6) : 0;
  const fields = { name, contact: contactScore, experience, education, skills };
  return {
    name: round2(name),
    contact: round2(contactScore),
    experience: round2(experience),
    education: round2(education),
    skills: round2(skills),
    overall: round2(average(Object.values(fields))),
  };
}

/** A summary written at the top without a heading: the long lines after the name and contact details. */
function summaryFromTop(top: readonly Line[]): string | null {
  const paragraph = top.filter((line) => wordCount(line.text) >= SUMMARY_MIN_WORDS || /[.!?]$/.test(line.text.trim()));
  const text = joinWrapped(paragraph.map((line) => line.text));
  return wordCount(text) >= SUMMARY_MIN_WORDS ? text : null;
}

/** The structured résumé from its lines. */
function resultOf(document: ReadDocument, format: SourceFormat | null, options: ParseOptions, warnings: string[]): ResumeResult {
  const now = options.now ?? new Date();
  const lines = document.lines;
  const result = emptyResult(format, warnings);
  const letters = lines.reduce((sum, line) => sum + (line.text.match(/\p{L}/gu)?.length ?? 0), 0);
  result.diagnostics.pages = document.pages;
  result.diagnostics.lineCount = lines.length;
  result.diagnostics.twoColumnPages = document.twoColumnPages;
  if (letters < MIN_TEXT_LETTERS) {
    warnings.push("The file has no readable text (it may be a scanned image; this parser does not do OCR).");
    return result;
  }

  const bodySize = bodyTextSize(lines);
  result.diagnostics.bodyTextSize = format === "text" ? null : bodySize;
  const sections = guarded("sections", warnings, [{ kind: "top", heading: null, lines: [...lines] } as Section], () => sectionsOf(lines, bodySize, now));
  const linesOfKind = (kind: SectionKind) => sections.filter((section) => section.kind === kind);
  if (sections.length === 1) warnings.push("No section headings were found; fields were looked for across the whole text.");

  result.experience = guarded("experience", warnings, [], () => linesOfKind("experience").flatMap((section) => experienceOf(section.lines, now)));
  const jobTitles = new Set(result.experience.map((job) => comparable(job.title ?? "")).filter(Boolean));
  const top = sections.length > 1 ? sections[0]!.lines : lines.slice(0, TOP_LINES_WITHOUT_HEADINGS);
  const contact = guarded<Contact>(
    "contact details",
    warnings,
    { name: null, nameStandsOut: false, headline: null, emails: [], phones: [], links: [], location: null },
    () => contactOf(top, linesOfKind("personal").flatMap((section) => section.lines), lines, document.links, jobTitles, now),
  );
  Object.assign(result, {
    name: contact.name,
    headline: contact.headline,
    emails: contact.emails,
    phones: contact.phones,
    links: contact.links,
    location: contact.location,
  });

  result.summary = guarded("summary", warnings, null, () => {
    const written = linesOfKind("summary").flatMap((section) => section.lines.map((line) => line.text));
    return written.length ? joinWrapped(written) : sections.length > 1 ? summaryFromTop(top) : null;
  });
  const skillSections = linesOfKind("skills");
  result.skills = guarded("skills", warnings, [], () => skillsOf(skillSections));
  result.education = guarded("education", warnings, [], () => linesOfKind("education").flatMap((section) => educationOf(section.lines, now)));
  result.projects = guarded("projects", warnings, [], () => linesOfKind("projects").flatMap((section) => projectsOf(section.lines, now)));
  result.certifications = guarded("certifications", warnings, [], () => linesOfKind("certifications").flatMap((section) => certificationsOf(section.lines, now)));
  result.languages = guarded("languages", warnings, [], () => linesOfKind("languages").flatMap((section) => languagesOf(section.lines)));
  result.totalExperienceYears = yearsCovered(
    result.experience.flatMap((job) => (job.startDate ? [{ start: job.startDate, end: job.current ? null : (job.endDate ?? job.startDate) }] : [])),
    now,
  );
  result.sections = sections
    .filter((section): section is Section & { kind: SectionKind } => section.kind !== "top")
    .map((section) => ({ kind: section.kind, heading: section.heading?.text ?? "", lines: section.lines.map((line) => line.text), page: section.heading?.page ?? 1 }));
  if (options.includeText !== false) result.text = lines.map((line) => line.text).join("\n");
  if (!linesOfKind("experience").length) warnings.push("No experience section was found.");
  result.diagnostics.confidence = confidenceOf(result, contact, skillSections.length);
  return result;
}

/** Reads the input into lines with the reader for its format. */
async function documentOf(bytes: Uint8Array, format: SourceFormat, options: ParseOptions, engine: PdfEngine): Promise<ReadDocument> {
  if (format === "pdf") return readPdf(bytes, { maxPages: options.maxPages ?? DEFAULT_MAX_PAGES, timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS }, engine);
  if (format === "docx") return readDocx(bytes);
  return readText(new TextDecoder("utf-8").decode(bytes));
}

const finish = (result: ResumeResult, started: number): ResumeResult => {
  result.diagnostics.elapsedMs = Math.round(performance.now() - started);
  return result;
};

/** A file's bytes given as a Uint8Array (a Node Buffer is one) or an ArrayBuffer; anything else is refused. */
export function bytesOfData(input: unknown): Uint8Array {
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (input instanceof Uint8Array) return input;
  throw new TypeError("Expected the file's bytes: a Uint8Array, a Buffer or an ArrayBuffer.");
}

/**
 * Parses a résumé whose bytes `readInput` gives, reading PDFs with `engine` (Node's or a browser's). Never rejects: a
 * file that cannot be read gives an empty result with the reason in `diagnostics.warnings`. Each platform's
 * `parseResume` is this with its own engine and its own kinds of input.
 */
export async function parseResumeWith(engine: PdfEngine, readInput: () => Promise<Uint8Array>, options: ParseOptions = {}): Promise<ResumeResult> {
  const started = performance.now();
  const warnings: string[] = [];
  let bytes: Uint8Array;
  try {
    bytes = await readInput();
  } catch (error) {
    return finish(emptyResult(null, [`Could not read the input: ${error instanceof Error ? error.message : String(error)}`]), started);
  }
  const detected = options.format ? { format: options.format, warning: null } : formatOf(bytes);
  if (!detected.format) return finish(emptyResult(null, [detected.warning ?? "Unknown file type."]), started);
  let document: ReadDocument;
  try {
    document = await documentOf(bytes, detected.format, options, engine);
  } catch (error) {
    return finish(emptyResult(detected.format, [`Could not read the ${detected.format.toUpperCase()} file: ${error instanceof Error ? error.message : String(error)}`]), started);
  }
  warnings.push(...document.warnings);
  return finish(resultOf(document, detected.format, options, warnings), started);
}

/** Parses a résumé given as plain text (for example text already pulled out of another system). Synchronous; never throws. */
export function parseResumeText(text: string, options: Omit<ParseOptions, "format" | "maxPages" | "timeoutMs"> = {}): ResumeResult {
  const started = performance.now();
  const warnings: string[] = [];
  const document = readText(typeof text === "string" ? text : "");
  return finish(resultOf(document, "text", options, warnings), started);
}

