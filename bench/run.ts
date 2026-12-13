import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readDate, yearsCovered } from "../src/extract/dates.js";
import { comparable } from "../src/extract/text.js";
import { parseResume } from "../src/index.js";
import type { ResumeResult } from "../src/types.js";
import { loadTruth, type Truth } from "./resume-dataset.js";

/**
 * Measures the parser's accuracy on résumés kept on this machine. Nothing here, and nothing it writes, goes into the
 * repository: résumés are real people's documents.
 *
 *   npm run bench -- --dataset <folder>        the public "Resume Dataset" (Resume/Resume.csv + data/data/<Category>/<ID>.pdf)
 *   npm run bench -- --labels <labels.json>    your own PDFs with hand-written expected values (see bench/README.md)
 *   --limit <n>                                read only every k-th résumé so about n are read
 *
 * Prints totals only. Per-résumé misses go to bench/out/ (git-ignored) for a closer look.
 */

const NOW = new Date("2026-12-10T00:00:00Z");
const OUT = path.join(import.meta.dirname, "out");

function argument(name: string): string | null {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? (process.argv[index + 1] ?? null) : null;
}

/** A running share: how many of the items counted were right. */
class Tally {
  right = 0;
  total = 0;
  add(ok: boolean, weight = 1) {
    this.total += weight;
    if (ok) this.right += weight;
  }
  toString() {
    return this.total ? `${((100 * this.right) / this.total).toFixed(1).padStart(5)}%  (${this.right}/${this.total})` : "   n/a";
  }
}

const same = (a: string | null | undefined, b: string | null | undefined) => Boolean(a && b && comparable(a) === comparable(b));
/** Lenient: one contains the other as whole words (a title with an extra word still counts). */
const overlaps = (a: string | null | undefined, b: string | null | undefined) => {
  if (!a || !b) return false;
  const [x, y] = [` ${comparable(a)} `, ` ${comparable(b)} `];
  return x.trim() !== "" && y.trim() !== "" && (x.includes(y) || y.includes(x));
};
const sameDate = (written: string, date: { year: number; month: number | null } | null) => {
  const truth = readDate(written, NOW);
  return Boolean(truth && date && truth.year === date.year && (truth.month === null || truth.month === date.month));
};

async function benchDataset(folder: string, limit: number | null) {
  const csv = path.join(folder, "Resume", "Resume.csv");
  const pdfFolder = path.join(folder, "data", "data");
  if (!existsSync(csv) || !existsSync(pdfFolder)) throw new Error(`${folder} should hold Resume/Resume.csv and data/data/.`);
  const truthById = loadTruth(csv);
  let files = readdirSync(pdfFolder).flatMap((category) =>
    readdirSync(path.join(pdfFolder, category))
      .filter((file) => file.endsWith(".pdf"))
      .map((file) => path.join(pdfFolder, category, file)),
  );
  files.sort();
  if (limit && files.length > limit) {
    const step = files.length / limit;
    files = Array.from({ length: limit }, (_, i) => files[Math.floor(i * step)]!);
  }

  const t = {
    read: new Tally(),
    sectionRecall: new Tally(),
    sectionPrecision: new Tally(),
    jobCount: new Tally(),
    jobStart: new Tally(),
    jobEnd: new Tally(),
    jobTitleExact: new Tally(),
    jobTitleLoose: new Tally(),
    jobCompany: new Tally(),
    years: new Tally(),
    eduDegree: new Tally(),
    eduInstitution: new Tally(),
    eduField: new Tally(),
    skills: new Tally(),
  };
  const details: object[] = [];
  let milliseconds = 0;
  for (const [index, file] of files.entries()) {
    const truth = truthById.get(path.basename(file, ".pdf"));
    if (!truth) continue;
    const started = performance.now();
    const result = await parseResume(file, { now: NOW, includeText: false });
    milliseconds += performance.now() - started;
    const misses = scoreDataset(truth, result, t);
    if (misses.length) details.push({ id: truth.id, category: truth.category, misses });
    if ((index + 1) % 100 === 0) process.stderr.write(`  ${index + 1}/${files.length}\n`);
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, "dataset-misses.json"), JSON.stringify(details, null, 1));
  console.log(`\nResume Dataset: ${t.read.total} résumés, ${(milliseconds / Math.max(t.read.total, 1)).toFixed(0)} ms each on average`);
  for (const [name, tally] of Object.entries(t)) console.log(`  ${name.padEnd(18)} ${tally}`);
}

/** Adds one résumé's results to the tallies and returns what it got wrong. */
function scoreDataset(truth: Truth, result: ResumeResult, t: Record<string, Tally>): string[] {
  const misses: string[] = [];
  const readOk = result.diagnostics.lineCount > 0;
  t.read!.add(readOk);
  if (!readOk) return [`not read: ${result.diagnostics.warnings.join("; ")}`];

  const found = new Set(result.sections.map((s) => comparable(s.heading)));
  const truthTitles = new Set(truth.sectionTitles.map(comparable).filter(Boolean));
  for (const title of truthTitles) {
    t.sectionRecall!.add(found.has(title));
    if (!found.has(title)) misses.push(`section missed: ${title}`);
  }
  for (const title of found) {
    t.sectionPrecision!.add(truthTitles.has(title));
    if (!truthTitles.has(title)) misses.push(`section extra: ${title}`);
  }

  if (truth.jobs.length) {
    t.jobCount!.add(result.experience.length === truth.jobs.length);
    if (result.experience.length !== truth.jobs.length) misses.push(`jobs: ${result.experience.length} found, ${truth.jobs.length} expected`);
  }
  const used = new Set<number>();
  for (const job of truth.jobs) {
    if (!readDate(job.start, NOW)) continue;
    const match = result.experience.findIndex((p, i) => !used.has(i) && sameDate(job.start, p.startDate));
    t.jobStart!.add(match >= 0);
    if (match < 0) {
      misses.push(`job start missed: ${job.start} (${job.title})`);
      continue;
    }
    used.add(match);
    const predicted = result.experience[match]!;
    const endOk = /current|present/i.test(job.end) ? predicted.current : sameDate(job.end, predicted.endDate);
    t.jobEnd!.add(endOk);
    t.jobTitleExact!.add(same(predicted.title, job.title));
    t.jobTitleLoose!.add(overlaps(predicted.title, job.title));
    if (!overlaps(predicted.title, job.title)) misses.push(`title: "${predicted.title}" vs "${job.title}"`);
    if (job.company) t.jobCompany!.add(same(predicted.company, job.company));
  }
  const truthSpans = truth.jobs.flatMap((job) => {
    const start = readDate(job.start, NOW);
    const ongoing = /current|present/i.test(job.end);
    const end = ongoing ? null : readDate(job.end, NOW);
    return start && (end || ongoing) ? [{ start, end }] : [];
  });
  const truthYears = yearsCovered(truthSpans, NOW);
  if (truthYears !== null) {
    const ok = result.totalExperienceYears !== null && Math.abs(result.totalExperienceYears - truthYears) <= 0.5;
    t.years!.add(ok);
    if (!ok) misses.push(`years: ${result.totalExperienceYears} vs ${truthYears}`);
  }

  for (const entry of truth.education) {
    if (entry.degree) {
      const match = result.education.find((p) => overlaps(p.degree, entry.degree));
      t.eduDegree!.add(Boolean(match));
      if (!match) misses.push(`degree missed: ${entry.degree}`);
      if (entry.field) t.eduField!.add(result.education.some((p) => overlaps(p.field, entry.field)));
    }
    if (entry.institution) {
      const ok = result.education.some((p) => overlaps(p.institution, entry.institution));
      t.eduInstitution!.add(ok);
      if (!ok) misses.push(`institution missed: ${entry.institution}`);
    }
  }
  if (truth.hasSkillsSection) t.skills!.add(result.skills.length > 0);
  return misses;
}

/** Hand-labelled résumés: see bench/README.md for the labels file. */
interface Label {
  file: string;
  /** Words of the person's name (e.g. from the file name), compared without printing the parsed name. */
  nameWords?: string[];
  email?: boolean;
  phone?: boolean;
  location?: boolean;
  jobs?: { title: string; company?: string; start?: string }[];
  education?: { degree?: string; institution?: string }[];
  skills?: boolean;
  sections?: string[];
}

async function benchLabels(labelsPath: string) {
  const labels = JSON.parse(readFileSync(labelsPath, "utf8")) as { folder: string; resumes: Label[] };
  const t = {
    read: new Tally(),
    name: new Tally(),
    email: new Tally(),
    phone: new Tally(),
    location: new Tally(),
    sections: new Tally(),
    jobCount: new Tally(),
    jobTitle: new Tally(),
    jobCompany: new Tally(),
    jobStart: new Tally(),
    eduDegree: new Tally(),
    eduInstitution: new Tally(),
    skills: new Tally(),
  };
  const details: object[] = [];
  for (const label of labels.resumes) {
    const result = await parseResume(path.join(labels.folder, label.file), { now: NOW, includeText: false });
    const misses: string[] = [];
    t.read.add(result.diagnostics.lineCount > 0);
    if (label.nameWords) {
      const words = new Set(comparable(result.name ?? "").split(" "));
      const ok = label.nameWords.every((w) => words.has(comparable(w)));
      t.name.add(ok);
      if (!ok) misses.push("name");
    }
    if (label.email !== undefined) t.email.add(result.emails.length > 0 === label.email);
    if (label.phone !== undefined) t.phone.add(result.phones.length > 0 === label.phone);
    if (label.location !== undefined) t.location.add(Boolean(result.location) === label.location);
    for (const kind of label.sections ?? []) {
      const ok = result.sections.some((s) => s.kind === kind);
      t.sections.add(ok);
      if (!ok) misses.push(`section ${kind}`);
    }
    if (label.jobs) {
      t.jobCount.add(result.experience.length === label.jobs.length);
      if (result.experience.length !== label.jobs.length) misses.push(`jobs ${result.experience.length}/${label.jobs.length}`);
      label.jobs.forEach((job, i) => {
        const predicted = result.experience.find((p) => overlaps(p.title, job.title)) ?? result.experience[i];
        t.jobTitle.add(overlaps(predicted?.title, job.title));
        if (!overlaps(predicted?.title, job.title)) misses.push(`job ${i + 1} title`);
        if (job.company) {
          t.jobCompany.add(overlaps(predicted?.company, job.company));
          if (!overlaps(predicted?.company, job.company)) misses.push(`job ${i + 1} company`);
        }
        if (job.start) {
          t.jobStart.add(sameDate(job.start, predicted?.startDate ?? null));
          if (!sameDate(job.start, predicted?.startDate ?? null)) misses.push(`job ${i + 1} start`);
        }
      });
    }
    for (const [i, entry] of (label.education ?? []).entries()) {
      if (entry.degree) {
        const ok = result.education.some((p) => overlaps(p.degree, entry.degree));
        t.eduDegree.add(ok);
        if (!ok) misses.push(`education ${i + 1} degree`);
      }
      if (entry.institution) {
        const ok = result.education.some((p) => overlaps(p.institution, entry.institution));
        t.eduInstitution.add(ok);
        if (!ok) misses.push(`education ${i + 1} institution`);
      }
    }
    if (label.skills !== undefined) t.skills.add(result.skills.length > 0 === label.skills);
    details.push({ file: label.file, misses });
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, "labelled-misses.json"), JSON.stringify(details, null, 1));
  console.log(`\nHand-labelled résumés: ${labels.resumes.length}`);
  for (const [name, tally] of Object.entries(t)) console.log(`  ${name.padEnd(18)} ${tally}`);
}

const dataset = argument("dataset");
const labels = argument("labels");
const limit = argument("limit");
if (!dataset && !labels) {
  console.error("Usage: npm run bench -- --dataset <folder> [--limit <n>] | --labels <labels.json>");
  process.exitCode = 1;
} else {
  if (dataset) await benchDataset(dataset, limit ? Number(limit) : null);
  if (labels) await benchLabels(labels);
}
