import { degreeLevelOf } from "./extract/education.js";
import { bodyTextSize, sectionKindOf, sectionsOf } from "./extract/sections.js";
import { skillsOf } from "./extract/skills.js";
import { comparable, distinct, isBullet, LABEL, withoutBullet, wordCount } from "./extract/text.js";
import { readText } from "./read/text.js";
import type { EducationLevel, ResumeResult } from "./types.js";

/**
 * Scores how well a parsed résumé fits a job, from 0 to 100, with plain counting only (no language model), in up to
 * four parts:
 * - skills:     how many of the job's skills the résumé has (in its skills list or anywhere in its text);
 * - keywords:   how closely the résumé covers each point the job lists under requirements and responsibilities. A point
 *               is compared as a whole: the share of its words the résumé has, where words the job repeats on every point
 *               ("team", "the") count for almost nothing and specific ones count most. Each point is worth the same, so
 *               no single loose word of the job text becomes a requirement of its own;
 * - experience: the résumé's years of work against the job's minimum years;
 * - education:  (off unless given a weight) the résumé's highest education level against the lowest level asked for.
 * A part the job gives nothing for is left out and the others share its weight. The score depends on the job and the
 * résumé only: no other job ads, no word lists and not the job's title take part, and what the résumé has that the job
 * does not ask for earns nothing.
 */

export type MatchPart = "skills" | "keywords" | "experience" | "education";

export interface JobDescription {
  title?: string | null;
  /** The skills the job asks for, one per item ("Python", "Forklift licence", "Food safety"). */
  skills?: readonly string[];
  /** The job's requirement and responsibility points: one per line of a text, or one per item of a list. */
  requirements?: string | readonly string[];
  /** The fewest years of experience asked for; read from `requirements` ("3+ years") when not given. */
  minYears?: number | null;
  /** The lowest education level asked for; read from `requirements` ("Bachelor's degree") when not given. */
  minEducation?: EducationLevel | null;
}

/** A job as free text (an ad as posted) or as structured fields. */
export type JobInput = string | JobDescription;

export interface MatchOptions {
  /** How much each part counts (defaults: skills 50, keywords 30, experience 20, education 0). */
  weights?: Partial<Record<MatchPart, number>>;
}

export interface MatchResult {
  /** 0–100; null when there was nothing to compare (see `reason`). */
  score: number | null;
  /** Why there is no score: the job gives nothing to compare, or the résumé has no readable text. */
  reason: "nothing_to_compare" | "no_resume_text" | null;
  skills: { score: number; matched: string[]; missing: string[] } | null;
  /** The job's points the résumé mostly covers (`matched`) and those it does not; `score` is the average coverage of all points. */
  keywords: { score: number; matched: string[]; missing: string[] } | null;
  experience: { score: number; resumeYears: number | null; requiredYears: number } | null;
  /** Only when the education part has a weight. */
  education: { score: number; resumeLevel: EducationLevel | null; requiredLevel: EducationLevel } | null;
  /** The weights used, out of 100: a part the job gave nothing for has 0 and the others share its weight. */
  weights: Record<MatchPart, number>;
}

const DEFAULT_WEIGHTS: Record<MatchPart, number> = { skills: 50, keywords: 30, experience: 20, education: 0 };
/** In the lists shown, a point counts as met when the résumé has at least this share of it. The score uses the exact share. */
const POINT_MET_SHARE = 0.5;
/** Words for small numbers, as job ads write minimum years ("five years"). */
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const AMOUNT = String.raw`\d+(?:\.\d+)?|${Object.keys(NUMBER_WORDS).join("|")}`;
/** "3 years", "3+ yrs", "3–5 years", "three to five years": the first amount is the minimum. */
const YEARS_ASKED = new RegExp(String.raw`\b(${AMOUNT})\s*\+?\s*(?:(?:-|–|—|to)\s*(?:${AMOUNT})\s*)?(?:years?|yrs?)\b`, "gi");
/** How far after "3 years" the word "experience" may be to say the years are about experience ("3+ years of hands-on experience"). */
const EXPERIENCE_NEARBY_CHARS = 40;
/** Education levels from lowest to highest, for comparing them. A certificate is not ranked: it is not a level of schooling. */
const LEVEL_RANK: Record<EducationLevel, number> = { secondary: 1, certificate: 0, diploma: 2, associate: 3, bachelor: 4, master: 5, doctorate: 6 };
/** Lines that talk about education, where words like "intermediate" or "diploma" name a qualification. */
const EDUCATION_CONTEXT = /\b(?:degrees?|diplomas?|graduat\w*|education|qualifications?|school)\b/i;
/** Levels whose words are unambiguous in any line ("Bachelor", "MBA", "PhD"). */
const UNAMBIGUOUS_LEVELS = new Set<EducationLevel>(["associate", "bachelor", "master", "doctorate"]);
/** The first line of a job ad is its title when it is this short. */
const TITLE_MAX_WORDS = 8;
/** A line over a list naming what follows ("What you will do") is at most this many words. */
const LIST_HEADING_MAX_WORDS = 5;

// ---------- Reading a job ad ----------

/**
 * The years of experience a text asks for ("3+ years", "3–5 years" → 3, "five years"), or null. A number followed closely
 * by "experience" wins over others ("a company with 50 years of history"); without one, the first number of years counts.
 */
export function yearsAsked(text: string): number | null {
  const found = [...text.matchAll(YEARS_ASKED)];
  if (!found.length) return null;
  // "Experience" must follow before the next number of years does, so it belongs to this one.
  const aboutExperience = found.find((match, index) => {
    const end = match.index + match[0].length;
    const windowEnd = Math.min(end + EXPERIENCE_NEARBY_CHARS, found[index + 1]?.index ?? Infinity);
    return /experience/i.test(text.slice(end, windowEnd));
  });
  const amount = (aboutExperience ?? found[0]!)[1]!.toLowerCase();
  return NUMBER_WORDS[amount] ?? Number(amount);
}

/** The lowest education level a text asks for ("Bachelor's degree or higher" → bachelor), or null. */
export function educationAsked(text: string): EducationLevel | null {
  let lowest: EducationLevel | null = null;
  for (const line of text.split(/\n|(?<=[.;])\s+/)) {
    const level = degreeLevelOf(line);
    if (!level || LEVEL_RANK[level] === 0) continue;
    if (!UNAMBIGUOUS_LEVELS.has(level) && !EDUCATION_CONTEXT.test(line)) continue;
    if (!lowest || LEVEL_RANK[level] < LEVEL_RANK[lowest]) lowest = level;
  }
  return lowest;
}

/**
 * A job ad's text read into a job description: its title (a short first line), its skills (from a skills section, or
 * "Skills: a, b, c" lines anywhere), its requirement points (every other line that is not a heading), and the years and
 * education level it asks for.
 */
export function parseJobDescription(text: string): JobDescription {
  const lines = readText(text).lines;
  const sections = sectionsOf(lines, bodyTextSize(lines), new Date());
  const headings = new Set(sections.flatMap((section) => (section.heading ? [section.heading] : [])));
  // "Required skills: Python, SQL" written anywhere in the ad.
  const skillLines = lines.filter((line) => sectionKindOf(line.text.match(LABEL)?.[1] ?? "") === "skills");
  const skillSections = sections.filter((section) => section.kind === "skills");
  const firstLine = lines[0]?.text ?? "";
  const titleLine = firstLine && wordCount(firstLine) <= TITLE_MAX_WORDS ? lines[0]! : null;
  const skillListLines = new Set([...skillLines, ...skillSections.flatMap((section) => section.lines)]);
  // A short line over a list ("Requirements", "What you'll do") names the points below it; it is not one.
  const isListHeading = (index: number) =>
    !isBullet(lines[index]!.text) &&
    wordCount(lines[index]!.text) <= LIST_HEADING_MAX_WORDS &&
    !/[\d.,;]/.test(lines[index]!.text) &&
    isBullet(lines[index + 1]?.text ?? "");
  return {
    title: titleLine?.text ?? null,
    skills: distinct(skillsOf([...skillSections, ...skillLines.map((line) => ({ lines: [line] }))]).map((skill) => skill.name)),
    requirements: lines
      .filter((line, index) => line !== titleLine && !headings.has(line) && !skillListLines.has(line) && !isListHeading(index))
      .map((line) => withoutBullet(line.text)),
    minYears: yearsAsked(text),
    minEducation: educationAsked(text),
  };
}

/** The job's requirement points: one per line or item, bullets taken off, lead-ins ("Strong expertise in:") left out. */
function pointsOf(requirements: string | readonly string[] | undefined): string[] {
  const items = typeof requirements === "string" ? requirements.split(/\r?\n/) : (requirements ?? []);
  return items.map((item) => withoutBullet(item).trim()).filter((item) => item !== "" && !item.endsWith(":"));
}

// ---------- Comparing words ----------

/**
 * Text prepared for word matching: lower case, punctuation turned into spaces. Characters that belong to technical
 * names stay ("c++", "c#", "node.js"), but a full stop that ends a sentence does not.
 */
function wordsOf(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/\.(?=\s|$)/g, " ")
    .replace(/[^\p{L}\p{N}+#.]+/gu, " ")
    .trim()} `;
}

/** The distinct words of a text worth matching on their own (not bare numbers or single letters). */
function distinctWords(text: string): Set<string> {
  return new Set(
    wordsOf(text)
      .trim()
      .split(" ")
      .filter((word) => word.length >= 2 && !/^[\d.]+$/.test(word)),
  );
}

/** The résumé's words, ready for matching: the whole text, and each two neighbouring words written together. */
interface ResumeWords {
  text: string;
  pairsJoined: Set<string>;
}

function resumeWordsOf(text: string): ResumeWords {
  const prepared = wordsOf(text);
  const list = prepared.trim().split(" ");
  const pairsJoined = new Set<string>();
  for (let i = 0; i + 1 < list.length; i++) pairsJoined.add(list[i]! + list[i + 1]!);
  return { text: prepared, pairsJoined };
}

/**
 * Whether a skill or word is in the résumé as whole words. A name written as two words on one side and one on the
 * other ("Power Point" / "PowerPoint") still counts; a word never matches inside a longer word ("Java" is not found in
 * "JavaScript").
 */
function resumeHas(resume: ResumeWords, term: string): boolean {
  const termWords = wordsOf(term).trim();
  if (!termWords) return false;
  if (resume.text.includes(` ${termWords} `)) return true;
  if (termWords.includes(" ")) return resume.text.includes(` ${termWords.replace(/ /g, "")} `);
  return resume.pairsJoined.has(termWords);
}

/** The résumé's text: its full text when it was kept, else its fields written out. */
function resumeTextOf(resume: ResumeResult): string {
  if (resume.text.trim()) return resume.text;
  return [
    resume.headline,
    resume.summary,
    ...resume.skills.map((skill) => skill.name),
    ...resume.experience.flatMap((job) => [job.title, job.company, ...job.description]),
    ...resume.education.flatMap((entry) => [entry.degree, entry.field, entry.institution, ...entry.details]),
    ...resume.projects.flatMap((project) => [project.name, ...project.description]),
    ...resume.certifications.map((certification) => certification.name),
    ...resume.sections.flatMap((section) => section.lines),
  ]
    .filter(Boolean)
    .join("\n");
}

/** How telling each word is, judged inside this one job: ln(points / points containing it). A word on every point weighs 0. */
function wordWeights(points: readonly Set<string>[]): Map<string, number> {
  const weights = new Map<string, number>();
  for (const word of new Set(points.flatMap((point) => [...point]))) {
    const containing = Math.max(1, points.filter((point) => point.has(word)).length);
    weights.set(word, Math.log(points.length / containing));
  }
  return weights;
}

/**
 * How much of one point the résumé has (0–1): the weight of its words found over the weight of all its words. A point
 * whose words all weigh nothing (a job of one point, or words on every point) is judged by how many of its words are found.
 */
function pointCoverage(words: ReadonlySet<string>, weights: ReadonlyMap<string, number>, resume: ResumeWords): number {
  let found = 0;
  let total = 0;
  let foundCount = 0;
  for (const word of words) {
    const weight = weights.get(word) ?? 0;
    total += weight;
    if (resumeHas(resume, word)) {
      found += weight;
      foundCount++;
    }
  }
  return total > 0 ? found / total : foundCount / words.size;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

// ---------- The score ----------

/** Scores a parsed résumé against a job (free text or structured fields). Never throws. */
export function matchResume(resume: ResumeResult, job: JobInput, options: MatchOptions = {}): MatchResult {
  const description = typeof job === "string" ? parseJobDescription(job) : job;
  const points = pointsOf(description.requirements);
  const configured = { ...DEFAULT_WEIGHTS, ...options.weights };

  const result: MatchResult = {
    score: null,
    reason: null,
    skills: null,
    keywords: null,
    experience: null,
    education: null,
    weights: { skills: 0, keywords: 0, experience: 0, education: 0 },
  };
  const text = resumeTextOf(resume);
  if (!text.trim()) return { ...result, reason: "no_resume_text" };
  const words = resumeWordsOf(text);
  const resumeSkills = new Set(resume.skills.map((skill) => comparable(skill.name)));
  const scores: Partial<Record<MatchPart, number>> = {};

  const skills = distinct((description.skills ?? []).map((skill) => skill.trim()).filter(Boolean));
  if (skills.length) {
    const matched = skills.filter((skill) => resumeSkills.has(comparable(skill)) || resumeHas(words, skill));
    scores.skills = matched.length / skills.length;
    result.skills = { score: round2(scores.skills), matched, missing: skills.filter((skill) => !matched.includes(skill)) };
  }

  const pointWords = points.map((point) => ({ point, words: distinctWords(point) })).filter((entry) => entry.words.size > 0);
  if (pointWords.length) {
    const weights = wordWeights(pointWords.map((entry) => entry.words));
    const covered = pointWords.map((entry) => ({ point: entry.point, share: pointCoverage(entry.words, weights, words) }));
    scores.keywords = covered.reduce((sum, entry) => sum + entry.share, 0) / covered.length;
    result.keywords = {
      score: round2(scores.keywords),
      matched: covered.filter((entry) => entry.share >= POINT_MET_SHARE).map((entry) => entry.point),
      missing: covered.filter((entry) => entry.share < POINT_MET_SHARE).map((entry) => entry.point),
    };
  }

  const requiredYears = description.minYears === undefined ? yearsAsked(points.join("\n")) : description.minYears;
  if (requiredYears !== null) {
    // No minimum ("0–2 years") is met by anyone; otherwise full marks at the minimum, part marks below it.
    scores.experience = requiredYears <= 0 ? 1 : Math.min(1, (resume.totalExperienceYears ?? 0) / requiredYears);
    result.experience = { score: round2(scores.experience), resumeYears: resume.totalExperienceYears, requiredYears };
  }

  const requiredLevel = description.minEducation === undefined ? educationAsked(points.join("\n")) : description.minEducation;
  if (configured.education > 0 && requiredLevel && LEVEL_RANK[requiredLevel] > 0) {
    const levels = resume.education.map((entry) => entry.level).filter((level): level is EducationLevel => level !== null && LEVEL_RANK[level] > 0);
    const resumeLevel = levels.sort((a, b) => LEVEL_RANK[b] - LEVEL_RANK[a])[0] ?? null;
    // Full marks at or above the level asked for; below it, the share of the way there.
    scores.education = resumeLevel ? Math.min(1, LEVEL_RANK[resumeLevel] / LEVEL_RANK[requiredLevel]) : 0;
    result.education = { score: round2(scores.education), resumeLevel, requiredLevel };
  }

  const parts = (Object.keys(scores) as MatchPart[]).filter((part) => configured[part] > 0);
  const weightSum = parts.reduce((sum, part) => sum + configured[part], 0);
  if (!weightSum) return { ...result, reason: "nothing_to_compare" };
  for (const part of parts) result.weights[part] = round2((configured[part] / weightSum) * 100);
  result.score = Math.round((parts.reduce((sum, part) => sum + scores[part]! * configured[part], 0) / weightSum) * 100);
  return result;
}
