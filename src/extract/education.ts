import type { Line } from "../read/line.js";
import type { Education, EducationLevel, ResumeDate } from "../types.js";
import { isPlace } from "./contact.js";
import { dateRangesIn, datesIn } from "./dates.js";
import { continuesLine, joinWrappedLines } from "./lists.js";
import { isBullet, isLabelLine, shorten, trimSeparators, withoutBullet, wordCount } from "./text.js";

/**
 * Reads the entries of an education section: the degree (and its level), the subject, the school, its place, the dates
 * and the grade. Degree and school words are the general vocabulary of qualifications in English-language résumés
 * ("Bachelor", "B.Sc.", "Diploma", "University", "College"), nothing about any one school or subject.
 */

/**
 * Degree words, tried in this order: the first match gives the level ("PG Diploma" is a master's-level qualification,
 * "High School Diploma" is secondary). Abbreviations need their dots or a following "in" ("B.E.", "BS in"), so everyday
 * words like "be" or "ms" are not taken for one.
 */
const DEGREE_LEVELS: { level: EducationLevel; words: RegExp }[] = [
  { level: "doctorate", words: /(?<!\p{L})(?:ph\.?\s?d|doctor(?:ate| of)|d\.\s?phil|ed\.\s?d|pharm\.?\s?d|j\.?d|m\.d|dds|dvm|dnp|psy\.?d)(?!\p{L})/iu },
  {
    level: "master",
    words:
      /(?<!\p{L})(?:master'?s?|m\.?\s?tech|m\.\s?e\.?|m\.?\s?sc|m\.\s?s\.?|ms(?=\s+in\b)|mba|m\.b\.a\.?|mca|m\.?\s?com|m\.\s?a\.?|ma(?=\s+in\b)|m\.?\s?phil|mfa|llm|m\.?\s?eng|msw|msn|m\.\s?ed|mph|mpa|pgdm|pgcp|pg\s?diploma|post\s?-?\s?graduat\w*)(?!\p{L})/iu,
  },
  {
    level: "bachelor",
    words:
      /(?<!\p{L})(?:bachelor'?s?|b\.?\s?tech|b\.\s?e\.?|b\.?\s?sc|b\.\s?s\.?|bs(?=\s+in\b)|bca|bba|b\.b\.a\.?|b\.?\s?com|b\.\s?a\.?|ba(?=\s+in\b)|llb|b\.?\s?arch|b\.?\s?eng|bfa|bsw|bsn|b\.\s?ed|undergraduate)(?!\p{L})/iu,
  },
  { level: "associate", words: /(?<!\p{L})(?:associate'?s?(?=\s*(?:$|[:,|(–—-]|degree\b|of\b|in\b))|a\.\s?a\.?\s?s?\.?|aas)(?!\p{L})/iu },
  {
    level: "secondary",
    words:
      /(?<!\p{L})(?:high school|higher secondary|senior secondary|secondary school|hsc|ssc|class\s+(?:x|xii|10|12)(?:th)?|1[02]th|intermediate|pre-?university|cbse|icse|gcse|a-?levels?|o-?levels?|ged|matriculation)(?!\p{L})/iu,
  },
  { level: "diploma", words: /(?<!\p{L})(?:diploma|polytechnic)(?!\p{L})/iu },
  { level: "certificate", words: /(?<!\p{L})(?:certificate|certification)(?!\p{L})/iu },
];
/** The words that name a place of study. */
const SCHOOL_WORD =
  /(?<!\p{L})(?:university|college|institute|institutions?|school|academy|polytechnic|conservatory|seminary|faculty|campus|universidad|universit[éàä]t?|hochschule|école|ecole)(?!\p{L})/giu;
/** A grade as written: "GPA 3.8/4.0", "CGPA: 8.2", "9.8 CGPA", "85%", "First Class with Distinction", "magna cum laude". */
const GRADE =
  /\b(?:c?gpa|cpi|grade|percentage|percentile|marks|score|aggregate|result)\b\s*[:\-–]?\s*\d+(?:\.\d+)?\s*(?:\/\s*\d+(?:\.\d+)?|%)?|\b\d+(?:\.\d+)?\s*(?:\/\s*\d+(?:\.\d+)?\s*)?(?:c?gpa|cpi)\b|\b\d{1,3}(?:\.\d+)?\s*%|\b(?:first|second|third)\s+class(?:\s+with\s+distinction)?|\b(?:summa\s+|magna\s+)?cum\s+laude\b|\bwith\s+(?:distinction|honou?rs)\b/i;
const EVERY_GRADE = new RegExp(GRADE.source, "gi");
/** "Major: X", "Specialization: X", "Field of study: X". */
const FIELD_LABEL = /^(?:major|minor|specia[lz]i[sz]ation|field(?: of study)?|stream|branch|concentration|subject)s?\s*[:：]\s*(.+)$/iu;
/** Where the pieces of an education line split. */
const PIECE_SEPARATOR = /\s*\|\s*|\s+[–—-]\s+|\s*[:：]\s+|\s+[:：]\s*|,\s+|;\s*/u;
/** "Bachelor of Science in Biology": the degree before "in", the subject after it. */
const DEGREE_IN_SUBJECT = /^(.+?)\s+in\s+(.+)$/iu;
/** A piece of the subject studied is at most this many words. */
const FIELD_MAX_WORDS = 8;
const MAX_SHORT_TEXT = 150;
/** One or two capitalised words: a town written alone after the school ("Springfield"). */
const SHORT_PLACE = /^\p{Lu}[\p{L}.' -]*$/u;

/** The level of the degree words in a text, or null. */
export function degreeLevelOf(text: string): EducationLevel | null {
  return DEGREE_LEVELS.find((degree) => degree.words.test(text))?.level ?? null;
}

/**
 * Whether a piece is a place of study's name ("Springfield High School", "University of Leeds"): it holds a school word,
 * does not start with degree words ("High School Diploma", "Pre-University Education" are qualifications) and has no
 * degree words after its last school word.
 */
function namesSchool(piece: string): boolean {
  const last = [...piece.matchAll(SCHOOL_WORD)].at(-1);
  if (!last) return false;
  const startsWithDegree = DEGREE_LEVELS.some((degree) => degree.words.exec(piece.trimStart())?.index === 0);
  return !startsWithDegree && degreeLevelOf(piece.slice(last.index + last[0].length)) === null;
}
/** A piece that names a degree and is not a school's name ("High School Diploma" is; "Springfield High School" is not). */
const namesDegree = (piece: string) => degreeLevelOf(piece) !== null && !namesSchool(piece);

/**
 * The lines of an education section grouped into entries: a new entry starts at a second degree or a second school, or
 * at a school followed by a degree when the entry already has one ("SSC: 92%" / "Some University" / "B.Tech in …").
 * A line that only carries on the one above (wrapped at the column's edge) stays with it.
 */
function entriesOf(lines: readonly Line[], now: Date): Line[][] {
  const leftEdge = Math.min(...lines.map((line) => line.left));
  const bulletLeft = Math.min(...lines.filter((line) => isBullet(line.text)).map((line) => line.left), Infinity);
  const facts = lines.map((line) => {
    const pieces = piecesOf(line, now);
    return { degree: pieces.some(namesDegree), school: pieces.some(namesSchool) };
  });
  // Whether this section writes each school before its degree, from its first line that names either.
  const firstNamed = facts.find((fact) => fact.degree || fact.school);
  const schoolFirst = Boolean(firstNamed?.school && !firstNamed.degree);
  const entries: { lines: Line[]; degree: boolean; school: boolean }[] = [];
  for (const [index, line] of lines.entries()) {
    const { degree, school } = facts[index]!;
    const above = lines[index - 1];
    // A line naming a degree always starts its own entry, even after a line that reaches the column's edge.
    const wrapped = Boolean(above && continuesLine(above, line)) && !degree;
    // A line leads an entry when it starts at the section's left edge, or is a bullet at the outermost bullet level.
    const leads = line.left <= leftEdge + 4 || (isBullet(line.text) && line.left <= bulletLeft + 2);
    const entry = entries.at(-1);
    const schoolBeforeItsDegree =
      schoolFirst && school && !degree && Boolean(entry?.degree) && Boolean(facts[index + 1]?.degree && !facts[index + 1]?.school);
    const startsNew = !entry || (!wrapped && (leads || schoolBeforeItsDegree) && ((degree && entry.degree) || (school && entry.school) || schoolBeforeItsDegree));
    if (startsNew) entries.push({ lines: [line], degree, school });
    else {
      entry.lines.push(line);
      entry.degree ||= degree;
      entry.school ||= school;
    }
  }
  return entries.map((entry) => entry.lines);
}

/** An entry's start and end: its first date range, else its latest single date as the end (a graduation date). */
function datesOf(text: string, now: Date): { startDate: ResumeDate | null; endDate: ResumeDate | null } {
  const range = dateRangesIn(text, now)[0];
  if (range) return { startDate: range.start, endDate: range.end };
  const dates = datesIn(text, now).sort((a, b) => b.year - a.year || (b.month ?? 0) - (a.month ?? 0));
  return { startDate: null, endDate: dates[0] ?? null };
}

/** A line cut into pieces at separators, with dates and grades taken out. */
function piecesOf(line: Line, now: Date): string[] {
  let text = withoutBullet(line.parts.map((part) => part.text).join(" | ")).replace(EVERY_GRADE, " | ");
  for (const range of dateRangesIn(text, now)) text = text.replace(range.written, " | ");
  for (const date of datesIn(text, now)) text = text.replace(date.text, " | ");
  text = text.replace(/\(\s*\)|\(\s*\|\s*\)/g, " ").replace(/\b(?:expected|graduat(?:ed|ion|ing)|completed|passed|year of passing|batch)\b\s*[:：]?/gi, " ");
  return text
    .split(PIECE_SEPARATOR)
    .map((piece) => trimSeparators(piece.replace(/\s+/g, " ")))
    .filter((piece) => /\p{L}/u.test(piece));
}

/** One education entry read into its fields. */
function educationOfEntry(entryLines: readonly Line[], now: Date): Education {
  const lines = joinWrappedLines(entryLines);
  const text = lines.map((line) => line.text).join("\n");
  const grade = text.match(GRADE)?.[0].trim() ?? null;
  const { startDate, endDate } = datesOf(text, now);

  let degree: string | null = null;
  let level: EducationLevel | null = null;
  let field: string | null = null;
  let institution: string | null = null;
  let location: string | null = null;
  const placePieces = new Set<string>();
  const details: string[] = [];

  for (const line of lines) {
    const pieces = piecesOf(line, now);
    let usedLine = false;
    for (const [index, piece] of pieces.entries()) {
      const labelled = piece.match(FIELD_LABEL);
      const pieceLevel = degreeLevelOf(piece);
      if (labelled && !field) {
        field = labelled[1]!.trim();
        usedLine = true;
      } else if (namesSchool(piece) && !institution) {
        institution = piece;
        // The place written after the school: "City, Region", or a lone town.
        const after: string[] = [];
        for (const candidate of pieces.slice(index + 1)) {
          if (!SHORT_PLACE.test(candidate) || wordCount(candidate) > 3 || namesSchool(candidate) || degreeLevelOf(candidate)) break;
          after.push(candidate);
        }
        // Several pieces must read as "City, Region"; one piece is a town only when short and the degree is named
        // elsewhere ("College | Nursing Coursework" names what was studied, not where).
        const entryHasDegree = lines.some((other) => piecesOf(other, now).some(namesDegree));
        const isTown = after.length === 1 && wordCount(after[0]!) <= 2 && entryHasDegree;
        if (isTown || (after.length > 1 && isPlace(after.join(", "), now))) {
          after.forEach((place) => placePieces.add(place));
          location ??= after.join(", ");
        }
        usedLine = true;
      } else if (pieceLevel && !degree) {
        const inSubject = piece.match(DEGREE_IN_SUBJECT);
        degree = inSubject ? inSubject[1]!.trim() : piece;
        level = pieceLevel;
        const next = pieces[index + 1];
        if (inSubject) field ??= inSubject[2]!.trim();
        else if (next && !namesSchool(next) && !degreeLevelOf(next) && !isPlace(next, now) && wordCount(next) <= FIELD_MAX_WORDS) field ??= next;
        usedLine = true;
      } else if (pieceLevel && !field) {
        // The degree written again with its subject ("… Bachelor of Arts in Economics"): the subject is taken from it.
        const inSubject = piece.match(DEGREE_IN_SUBJECT);
        if (inSubject) field = inSubject[2]!.trim();
      } else if (piece === field || placePieces.has(piece)) usedLine = true;
    }
    if (!usedLine && line !== lines[0]) details.push(withoutBullet(line.text));
  }

  // Without a school word, the school is the first piece that is not the degree, the subject or a place (on the entry's first two lines).
  if (!institution) {
    // "Roll Number: 123" names a detail, not a school: "Label: value" lines are left out.
    const candidates = lines.slice(0, 2).filter((line) => !isLabelLine(withoutBullet(line.text))).flatMap((line) => piecesOf(line, now));
    institution = candidates.find((piece) => piece !== degree && piece !== field && !degreeLevelOf(piece) && !isPlace(piece, now) && !FIELD_LABEL.test(piece)) ?? null;
    if (institution) {
      const index = details.findIndex((detail) => detail.includes(institution!));
      if (index >= 0) details.splice(index, 1);
    }
  }
  // An entry with a school but no degree words names what was studied in its other piece ("College | Nursing coursework").
  if (!degree && institution) {
    const other = lines.slice(0, 2).flatMap((line) => piecesOf(line, now)).find((piece) => piece !== institution && !isPlace(piece, now) && !placePieces.has(piece));
    if (other && wordCount(other) <= FIELD_MAX_WORDS) degree = other;
  }

  const clean = (value: string | null) => (value ? shorten(value, MAX_SHORT_TEXT) : null);
  return {
    degree: clean(degree),
    level,
    field: clean(field),
    institution: clean(institution),
    location: clean(location),
    startDate,
    endDate,
    grade: clean(grade),
    details: details.filter((detail) => !grade || detail.trim() !== grade),
  };
}

/** The entries of one education section, in the order written. */
export function educationOf(sectionLines: readonly Line[], now: Date): Education[] {
  if (!sectionLines.length) return [];
  return entriesOf(sectionLines, now)
    .map((lines) => educationOfEntry(lines, now))
    .filter((entry) => entry.degree || entry.institution);
}
