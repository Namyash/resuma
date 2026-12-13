/**
 * The public shape of a parsed résumé. Every field is always present: text fields are null and lists are empty when the
 * résumé gives nothing for them, so callers never need to check whether a key exists.
 */

/** A date as the résumé wrote it, read into a year and (when given) a month. */
export interface ResumeDate {
  /** The date as written, e.g. "Jan 2020", "03/2019", "2021". */
  text: string;
  year: number;
  /** 1–12, or null when only the year (or a season) is written. */
  month: number | null;
}

export type LinkKind =
  | "linkedin"
  | "github"
  | "gitlab"
  | "bitbucket"
  | "stackoverflow"
  | "twitter"
  | "behance"
  | "dribbble"
  | "medium"
  | "kaggle"
  | "website";

export interface ResumeLink {
  url: string;
  kind: LinkKind;
}

export interface Skill {
  name: string;
  /** The group label the résumé put the skill under ("Languages" in "Languages: Python, Go"), or null. */
  group: string | null;
}

export interface Experience {
  title: string | null;
  company: string | null;
  location: string | null;
  startDate: ResumeDate | null;
  /** null when the job is current or no end is written. */
  endDate: ResumeDate | null;
  /** Whether the résumé says the job is still going ("Present", "Current", "since 2021"). */
  current: boolean;
  /** Months from start to end (to this month when current), counting both; null without a start date. */
  durationMonths: number | null;
  /** The lines written under the job, one per bullet or paragraph. */
  description: string[];
}

export type EducationLevel = "doctorate" | "master" | "bachelor" | "associate" | "diploma" | "certificate" | "secondary";

export interface Education {
  /** The qualification as written ("Bachelor of Science", "B.Tech", "High School Diploma"). */
  degree: string | null;
  /** The level the degree words point to, or null when the words name none. */
  level: EducationLevel | null;
  /** The subject studied ("Computer Science"). */
  field: string | null;
  institution: string | null;
  location: string | null;
  startDate: ResumeDate | null;
  endDate: ResumeDate | null;
  /** A grade as written ("GPA: 3.8/4.0", "CGPA 8.2", "First Class", "85%"). */
  grade: string | null;
  /** Any other lines under the entry (coursework, honours, thesis…). */
  details: string[];
}

export interface Project {
  name: string;
  description: string[];
  startDate: ResumeDate | null;
  endDate: ResumeDate | null;
  /** Web addresses written in the project's entry. */
  links: string[];
}

export interface Certification {
  name: string;
  /** Who issued it, when the entry names it apart from the title ("AWS Solutions Architect – Amazon Web Services"). */
  issuer: string | null;
  date: ResumeDate | null;
}

export interface Language {
  name: string;
  /** The level as written ("Native", "Fluent", "C1", "Professional working proficiency"), or null. */
  level: string | null;
}

export type SectionKind =
  | "summary"
  | "experience"
  | "education"
  | "skills"
  | "projects"
  | "certifications"
  | "languages"
  | "awards"
  | "publications"
  | "volunteering"
  | "activities"
  | "interests"
  | "courses"
  | "references"
  | "personal"
  | "other";

/** A section the parser found: its heading as written, what kind it is, and its text. */
export interface ResumeSection {
  kind: SectionKind;
  heading: string;
  /** The section's lines, wrapped lines kept apart. */
  lines: string[];
  page: number;
}

export type SourceFormat = "pdf" | "docx" | "text";

/**
 * How sure the parser is of each field, from 0 (nothing found) to 1. These are rule-based scores from layout signals
 * (for example a name written larger than the body text scores higher than one that is not), not probabilities.
 */
export interface FieldConfidence {
  name: number;
  contact: number;
  experience: number;
  education: number;
  skills: number;
  /** The average of the fields above. */
  overall: number;
}

export interface Diagnostics {
  /** The file type that was read, or null when it could not be told. */
  format: SourceFormat | null;
  pages: number;
  lineCount: number;
  /** Pages laid out in two columns (PDF only). */
  twoColumnPages: number[];
  /** The size most body text is written in, in points (PDF and DOCX). */
  bodyTextSize: number | null;
  confidence: FieldConfidence;
  /** Things the parser could not read or had to guess; never fatal. */
  warnings: string[];
  /** Milliseconds spent reading and parsing. */
  elapsedMs: number;
}

export interface ResumeResult {
  name: string | null;
  /** The short line under the name that says what the person does ("Senior Data Analyst"), when there is one. */
  headline: string | null;
  emails: string[];
  phones: string[];
  links: ResumeLink[];
  location: string | null;
  summary: string | null;
  skills: Skill[];
  experience: Experience[];
  /** Years covered by the experience dates, with overlapping jobs counted once; null when no job has dates. */
  totalExperienceYears: number | null;
  education: Education[];
  projects: Project[];
  certifications: Certification[];
  languages: Language[];
  sections: ResumeSection[];
  /** The résumé's whole text in reading order (empty when `includeText` is false). */
  text: string;
  diagnostics: Diagnostics;
}

export interface ParseOptions {
  /** The file type, when the input's own bytes should not decide it. */
  format?: SourceFormat;
  /** "Today", for current jobs and durations. Defaults to the moment of parsing; pass one for repeatable results. */
  now?: Date;
  /** PDF pages read at most (default 10). */
  maxPages?: number;
  /** Longest time a PDF may take to read, in milliseconds (default 20000). */
  timeoutMs?: number;
  /** Whether `text` holds the whole résumé text (default true). */
  includeText?: boolean;
}
