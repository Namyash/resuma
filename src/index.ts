/**
 * resuma-parser: a rule-based résumé / CV parser. Reads PDF, DOCX and plain-text résumés with their layout and returns typed,
 * structured data. No AI model, no network access.
 *
 * @example
 * import { parseResume } from "resuma-parser";
 * const resume = await parseResume("cv.pdf");
 * console.log(resume.name, resume.experience[0]?.title, resume.totalExperienceYears);
 */
export { parseResume, type ResumeInput } from "./parse-node.js";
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
