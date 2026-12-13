import { readFileSync } from "node:fs";

/**
 * Ground truth for the public "Resume Dataset" layout (a CSV with columns ID, Resume_str, Resume_html, Category, and one
 * PDF per row at data/data/<Category>/<ID>.pdf). Each PDF was printed from the row's HTML, whose tags mark the section
 * titles, job titles, companies, dates, degrees and schools, so the HTML says what the parser should find in the PDF.
 * The dataset itself is never stored in this repository: pass its folder to the benchmark.
 */

export interface TruthJob {
  title: string;
  company: string;
  start: string;
  end: string;
}

export interface TruthEducation {
  degree: string;
  field: string;
  institution: string;
  dates: string[];
}

export interface Truth {
  id: string;
  category: string;
  sectionTitles: string[];
  jobs: TruthJob[];
  education: TruthEducation[];
  hasSkillsSection: boolean;
}

/** The rows of a CSV file (quoted fields may hold commas, quotes and line breaks). */
function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") field += char;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

/** The text of every element whose class attribute starts with the class (styling classes may follow: "jobtitle txtBold"). */
function spansOf(html: string, className: string): string[] {
  const found: string[] = [];
  const pattern = new RegExp(`<span[^>]*class="${className}(?: [^"]*)?"[^>]*>([\\s\\S]*?)</span>`, "g");
  for (const match of html.matchAll(pattern)) found.push(textOf(match[1]!));
  return found;
}

/** The truth of one row's HTML. */
function truthOf(id: string, category: string, html: string): Truth {
  const sections = html.split(/<div class="section(?: [^"]*)?"/).slice(1);
  const sectionTitles: string[] = [];
  const jobs: TruthJob[] = [];
  const education: TruthEducation[] = [];
  let hasSkillsSection = false;
  for (const section of sections) {
    const code = section.match(/id="SECTION_([A-Z]+)/)?.[1] ?? "";
    const title = section.match(/class="sectiontitle[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1];
    if (title) sectionTitles.push(textOf(title));
    if (code === "SKLL" || code === "HILT") hasSkillsSection = true;
    for (const paragraph of section.split(/<div class="paragraph(?: [^"]*)?"/).slice(1)) {
      const dates = spansOf(paragraph, "jobdates");
      if (code === "EXPR") {
        const title = spansOf(paragraph, "jobtitle")[0] ?? "";
        const company = spansOf(paragraph, "companyname")[0] ?? "";
        if (title || company || dates.length) jobs.push({ title, company, start: dates[0] ?? "", end: dates[1] ?? "" });
      } else if (code === "EDUC") {
        const degree = spansOf(paragraph, "degree")[0] ?? "";
        const institution = spansOf(paragraph, "companyname companyname_educ")[0] ?? "";
        if (degree || institution) education.push({ degree, field: spansOf(paragraph, "programline")[0] ?? "", institution, dates });
      }
    }
  }
  return { id, category, sectionTitles, jobs, education, hasSkillsSection };
}

/** The truth for every row of the dataset's CSV, by résumé ID. */
export function loadTruth(csvPath: string): Map<string, Truth> {
  const rows = csvRows(readFileSync(csvPath, "utf8"));
  const header = rows[0] ?? [];
  const column = (name: string) => header.indexOf(name);
  const [idColumn, htmlColumn, categoryColumn] = [column("ID"), column("Resume_html"), column("Category")];
  if (idColumn < 0 || htmlColumn < 0) throw new Error(`${csvPath} does not have the ID and Resume_html columns.`);
  const truth = new Map<string, Truth>();
  for (const row of rows.slice(1)) {
    const id = row[idColumn]?.trim();
    if (id) truth.set(id, truthOf(id, row[categoryColumn] ?? "", row[htmlColumn] ?? ""));
  }
  return truth;
}
