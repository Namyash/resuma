import type { Line } from "../read/line.js";
import type { SectionKind } from "../types.js";
import { dateRangesIn } from "./dates.js";
import { isAllCaps, isBullet, wordCount } from "./text.js";

/**
 * Splits a résumé's lines into its sections. A heading is found by its look first (a short line in capitals, in bold, in
 * larger text, or with a heading style) and by the everyday words résumés use for section headings. Once some headings are
 * known, lines written exactly like them count as headings too, even in words this file does not know.
 */

export interface Section {
  /** "top" holds the lines before the first heading: usually the name and contact details. */
  kind: SectionKind | "top";
  heading: Line | null;
  lines: Line[];
}

/**
 * The words that name each kind of section, tried in this order (the first match wins, so "Volunteer Experience" is
 * volunteering and "Academic Projects" is projects). Everyday English résumé headings only.
 */
const SECTION_WORDS: [SectionKind, RegExp][] = [
  ["volunteering", /\bvolunteer(?:ing)?\b|\bcommunity (?:service|involvement)\b/],
  ["projects", /\bprojects?\b|\bportfolio\b/],
  ["certifications", /\bcertifications?\b|\bcertificates?\b|\blicen[cs]es?\b|\bcredentials\b|\baccreditations?\b/],
  ["education", /\beducation(?:al)?\b|\bacademics?\b|\bacademic (?:background|qualifications?|details|record|history)\b|\bschooling\b|\bstudies\b/],
  ["summary", /\bsummary\b|\bprofile\b|\bobjectives?\b|\babout(?: me)?\b|\boverview\b|\bintroduction\b|\bpersonal statement\b|\bsynopsis\b/],
  ["experience", /\bexperiences?\b|\bemployment\b|\bwork history\b|\bcareer history\b|\bprofessional history\b|\binternships?\b|\bpositions held\b|\bwork\b/],
  ["languages", /^(?:(?:spoken|foreign|known)\s+)?languages?(?:\s+(?:known|spoken|skills|proficiency))?$/],
  [
    "skills",
    /\bskills?\b|\bskillset\b|\btechnolog(?:y|ies)\b|\btechnical\b|\btools\b|\bcompetenc(?:y|ies|e|es)\b|\bexpertise\b|\bproficienc(?:y|ies)\b|\btech stack\b|\bstrengths\b|\bhighlights\b|\bqualifications?\b|\babilities\b|\bknowledge\b|\bcapabilities\b|\bprogramming\b/,
  ],
  ["awards", /\bawards?\b|\bhonou?rs\b|\bachievements?\b|\baccomplishments?\b|\brecognitions?\b|\bscholarships?\b/],
  ["publications", /\bpublications?\b|\bpapers\b|\bresearch\b|\bpatents?\b|\bpresentations\b|\bconferences?\b/],
  [
    "activities",
    /\bactivities\b|\bextra[- ]?curricular\b|\bleadership\b|\bpositions? of responsibility\b|\bresponsibilities\b|\bclubs\b|\bmemberships?\b|\baffiliations?\b|\bsocieties\b|\binvolvement\b/,
  ],
  ["interests", /\binterests\b|\bhobbies\b|\bpastimes\b/],
  ["courses", /\bcourses?\b|\bcoursework\b|\btrainings?\b|\bworkshops?\b|\bseminars?\b/],
  ["references", /\breferences?\b|\breferees?\b/],
  ["personal", /\bpersonal (?:details|information|data|particulars)\b|\bcontact(?: information| details| me)?\b|\bdeclaration\b|\badditional information\b/],
];

/**
 * Words that can surround a section word in a heading without changing what it is ("Key Skills", "Work and Education").
 * A plain-looking line counts as a heading only when nothing else is left after these and the section words.
 */
const HEADING_FILLER =
  /\b(?:and|of|my|the|in|for|key|core|professional|technical|relevant|additional|other|academic|personal|career|selected|related|areas?|main|recent|previous|notable|major|general|specific|computer|soft|hard|it|industry|software|employment|work|history|background|details|information|summary|list)\b|[&/,+]/g;

/** A heading is a short line… */
const HEADING_MAX_WORDS = 6;
const HEADING_MAX_CHARS = 50;
/** …and counts as larger than the body text from this share up. */
const LARGER_SHARE = 1.1;
/** A line starting this many points right of its section's lines is indented under them. */
const INDENT_POINTS = 4;
/** A heading found only by its look needs at least this share of the space the known headings have above them. */
const HEADING_GAP_SHARE = 0.75;

/** The size most of the résumé's text is written in (counted by letters): the yardstick for a heading's size. */
export function bodyTextSize(lines: readonly Line[]): number {
  const lettersBySize = new Map<number, number>();
  for (const line of lines) {
    const size = Math.round(line.size * 2) / 2;
    lettersBySize.set(size, (lettersBySize.get(size) ?? 0) + line.text.length);
  }
  return [...lettersBySize].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/** The kind of section a heading's words name, or null when they name none. */
export function sectionKindOf(heading: string): SectionKind | null {
  const words = heading.toLowerCase().replace(/[:：]\s*$/u, "").trim();
  return SECTION_WORDS.find(([, pattern]) => pattern.test(words))?.[0] ?? null;
}

/** How many words a heading has beyond section words and the filler around them ("Customer Experience Manager": 2). */
function wordsBeyondSectionWords(heading: string): number {
  let rest = heading.toLowerCase().replace(/[:：]\s*$/u, "");
  for (const [, pattern] of SECTION_WORDS) rest = rest.replace(new RegExp(pattern.source, "g"), " ");
  return wordCount(rest.replace(HEADING_FILLER, " "));
}

/** Whether a heading's words are nothing but section words and the filler around them ("Professional Experience"). */
const isOnlySectionWords = (heading: string): boolean => wordsBeyondSectionWords(heading) === 0;

/** How a line looks, in a form two lines can be compared by: size, bold, capitals. */
const lookOf = (line: Line) => `${Math.round(line.size)}|${line.bold}|${isAllCaps(line.text)}`;

/** Whether a line has the shape of a heading: short, one piece, no bullet, digits, e-mail or "Label: value", not a sentence. */
function hasHeadingShape(line: Line): boolean {
  if (line.parts.length > 1 || isBullet(line.text)) return false;
  const text = line.text.replace(/[\s:：–—-]+$/u, "").trim();
  if (!/^\p{L}/u.test(text) || /[.,;]$/.test(line.text.trim())) return false;
  if (!text || text.length > HEADING_MAX_CHARS || wordCount(text) > HEADING_MAX_WORDS) return false;
  return !/[\d@]/.test(text) && !/[:：]\s*\S/u.test(text);
}

/** What makes a line stand out from the body text. */
function standsOut(line: Line, bodySize: number): { caps: boolean; larger: boolean; bold: boolean; styled: boolean } {
  return {
    caps: isAllCaps(line.text),
    larger: line.size >= bodySize * LARGER_SHARE,
    bold: line.bold,
    styled: line.styleHeading,
  };
}

/** The section a line is the heading of, or null. Unknown words are left to the "learned look" pass in `sectionsOf`. */
function namedHeadingOf(line: Line, bodySize: number): SectionKind | null {
  if (!hasHeadingShape(line)) return null;
  const kind = sectionKindOf(line.text);
  if (!kind) return null;
  const look = standsOut(line, bodySize);
  // "Programming languages:" written like the text around it is a group label inside a section, not a section.
  if (/[:：]\s*$/u.test(line.text) && !look.caps && !look.larger && !look.styled && !look.bold) return null;
  // In capitals, larger or with a heading style, a heading may hold other words ("EXPERIENCE AT A GLANCE").
  if (look.caps || look.larger || look.styled) return kind;
  // In bold or plain text, every word must be a section word, so a bold job title ("Sales Intern") is not taken for one.
  return isOnlySectionWords(line.text) ? kind : null;
}

/**
 * The résumé split into its sections, in reading order. Lines before the first heading are the "top". Each column of a
 * two-column page carries on in its own section; a column or page that starts without a heading continues the section
 * it was in before.
 */
export function sectionsOf(lines: readonly Line[], bodySize: number, now: Date): Section[] {
  const named = lines.map((line) => namedHeadingOf(line, bodySize));
  const headingLook = learnedHeadingLook(lines, named);
  // Headings usually have more space above them than the lines inside a section: the smallest space above a known
  // heading (leaving out the first line of a page, which has none) is the least an unknown one needs.
  const headingGaps = lines.filter((line, index) => named[index] && line.gapAbove > 0).map((line) => line.gapAbove);
  const headingGap = headingGaps.length ? Math.min(...headingGaps) * HEADING_GAP_SHARE : 0;

  const top: Section = { kind: "top", heading: null, lines: [] };
  const sections: Section[] = [top];
  const sectionOf = new Map<string, Section>();
  let lastSection: Section = top;
  let sawHeading = false;
  for (const [index, line] of lines.entries()) {
    let kind: SectionKind | null = named[index] ?? null;
    // Words the vocabulary does not know make a heading only without a comma ("City, Region" is a place, not a heading).
    const spacedLikeHeading = line.gapAbove >= headingGap || line.gapAbove === 0;
    if (!kind && sawHeading && headingLook && lookOf(line) === headingLook && spacedLikeHeading && hasHeadingShape(line) && !line.text.includes(",")) {
      // A line written like the known headings is a heading too, unless dates on it or just below make it a job's title.
      const next = lines[index + 1];
      const dated = dateRangesIn(line.text, now).length > 0 || (next ? dateRangesIn(next.text, now).length > 0 : false);
      if (!dated) kind = "other";
    }
    const columnKey = `${line.page}|${line.column}`;
    // The section the line belongs to if it is not a heading: a column with no heading yet on this page carries on from
    // the same column of an earlier page, else from the last section.
    const current = sectionOf.get(columnKey) ?? (line.column !== 0 ? sectionOf.get(`column|${line.column}`) : undefined) ?? lastSection;
    if (kind && (isIndentedInside(line, current, bodySize) || isTitleAboveDates(line, lines[index + 1], current, now))) kind = null;
    if (kind) {
      sawHeading = true;
      const section: Section = { kind, heading: line, lines: [] };
      sections.push(section);
      sectionOf.set(columnKey, section);
      if (line.column !== 0) sectionOf.set(`column|${line.column}`, section);
      lastSection = section;
      continue;
    }
    current.lines.push(line);
  }
  return sections;
}

/**
 * Whether a heading-like line is one of its section's points: indented from the section's own lines and written no
 * larger than the body ("Good communication skills" under Skills). A larger line may be indented too: a centred heading.
 */
function isIndentedInside(line: Line, section: Section, bodySize: number): boolean {
  // Only lines of the same column on the same page show where the section's text starts.
  const neighbours = section.lines.filter((other) => other.page === line.page && other.column === line.column);
  if (section.kind === "top" || !neighbours.length || line.size >= bodySize * LARGER_SHARE) return false;
  return line.left > Math.min(...neighbours.map((other) => other.left)) + INDENT_POINTS;
}

/**
 * Whether a heading-like line inside an experience section is a job title written above its dates ("TECHNICAL PROJECT
 * MANAGER" over "Jan 2010 to Sep 2012 Company"): the next line in the same column starts with a date range, and the line
 * has words beyond section words ("Professional Experience" stays a heading).
 */
function isTitleAboveDates(line: Line, next: Line | undefined, section: Section, now: Date): boolean {
  if (section.kind !== "experience" || !next || next.column !== line.column || isBullet(next.text)) return false;
  const startsWithDates = dateRangesIn(next.text, now).some((range) => range.index === 0 || next.text.trimStart().startsWith(range.written));
  return startsWithDates && wordsBeyondSectionWords(line.text) > 0;
}

/**
 * How this résumé's headings look, learned from the headings found by their words: the look most of them share, when at
 * least two do and it differs from the body text. Null when there is nothing to learn.
 */
function learnedHeadingLook(lines: readonly Line[], named: readonly (SectionKind | null)[]): string | null {
  const counts = new Map<string, number>();
  lines.forEach((line, index) => {
    if (named[index]) counts.set(lookOf(line), (counts.get(lookOf(line)) ?? 0) + 1);
  });
  const [look, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  // The body's look: the one most letters are written in.
  const lettersByLook = new Map<string, number>();
  for (const line of lines) lettersByLook.set(lookOf(line), (lettersByLook.get(lookOf(line)) ?? 0) + line.text.length);
  const bodyLook = [...lettersByLook].sort((a, b) => b[1] - a[1])[0]?.[0];
  return look && count >= 2 && look !== bodyLook ? look : null;
}
