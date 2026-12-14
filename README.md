# resuma-parser

[![npm version](https://img.shields.io/npm/v/resuma-parser)](https://www.npmjs.com/package/resuma-parser)
[![CI](https://github.com/Namyash/resuma-parser/actions/workflows/ci.yml/badge.svg)](https://github.com/Namyash/resuma-parser/actions/workflows/ci.yml)
[![licence: MIT](https://img.shields.io/npm/l/resuma-parser)](https://github.com/Namyash/resuma-parser/blob/main/LICENSE)

![A résumé's name, job title, company, dates and skills, each highlighted and joined by a line to the same value in resuma-parser's JSON output](https://raw.githubusercontent.com/Namyash/resuma-parser/main/docs/brand/social-preview.png)

**Try it in your browser: [namyash.github.io/resuma-parser](https://namyash.github.io/resuma-parser/).** Drop a résumé and see what
is read from it. It runs inside the page; nothing is uploaded.

> Formerly published as `resuma`. That package is deprecated: install `resuma-parser` instead; the API is the same.

A résumé / CV parser for JavaScript and TypeScript. Give it a PDF, a Word file (.docx) or plain text, and it returns
typed, structured data: name, contact details, links, summary, skills with their group labels, work experience with
dates and durations, total years of experience, education, projects, certifications and languages.

- **Rules, not AI.** No language model, no downloaded NLP model, no Python. The same input always gives the same output.
- **Nothing leaves your machine.** No network access at any point.
- **Reads layout, not just text.** PDF text is read with its position, size and font, so two-column pages, dates pushed
  to the right edge, bold or larger headings and indented descriptions are understood the way a person reads them,
  instead of as one flat stream of words.
- **For any trade.** No lists of companies, job titles, skills or places. Only the everyday words résumés use for section
  headings, months, degrees and "present".
- **Scores a résumé against a job** (skills, requirement points, years of experience) and says what matched and what is
  missing.
- **Never throws on a bad file.** You always get a result; anything it could not read is explained in
  `diagnostics.warnings`.

## Install

```bash
npm install resuma-parser
```

Node.js 22.13 or later. The only runtime dependency is [`pdfjs-dist`](https://www.npmjs.com/package/pdfjs-dist)
(Mozilla's PDF reader, Apache-2.0). DOCX files are read with Node's own `zlib`.

## Use

```ts
import { parseResume } from "resuma-parser";

const resume = await parseResume("cv.pdf"); // a path, a Buffer, a Uint8Array or an ArrayBuffer
console.log(resume.name, resume.emails[0]);
for (const job of resume.experience) console.log(job.title, "at", job.company, job.durationMonths, "months");
console.log("Years of experience:", resume.totalExperienceYears);
```

CommonJS works too:

```js
const { parseResume } = require("resuma-parser");
```

Text you already have (from a form, an e-mail, another system) can be parsed without a file:

```ts
import { parseResumeText } from "resuma-parser";
const resume = parseResumeText(text); // synchronous
```

### In a browser

The same parser runs in web pages: files are read in the page and nothing is sent anywhere. Bundlers (Vite, webpack,
esbuild…) pick the browser build automatically; it can also be imported as `resuma-parser/browser`.

```ts
import { parseResume } from "resuma-parser/browser";

input.addEventListener("change", async () => {
  const resume = await parseResume(input.files[0]); // a File or Blob, a Uint8Array or an ArrayBuffer
  console.log(resume.name, resume.experience[0]?.title);
});
```

The PDF reader (pdfjs-dist) is loaded on the first PDF only and runs on the page's own thread, so there is no worker file
to host. The [demo page](https://namyash.github.io/resuma-parser/) is built this way from [`site/`](site/).

### Match a résumé to a job

```ts
import { matchResume, parseResume } from "resuma-parser";

const resume = await parseResume("cv.pdf");
const match = matchResume(resume, jobAdText); // the ad as posted, or { skills, requirements, minYears, minEducation }
console.log(match.score); // 0–100
console.log(match.skills?.missing, match.keywords?.missing); // the skills and requirement points the résumé lacks
```

The score is a weighted average of up to three parts, each reported with what matched and what is missing.

| Part | Weight | How it is counted |
|---|---|---|
| `skills` | 50 | Share of the job's skills found in the résumé's skills or anywhere in its text, as whole words ("Java" is not found in "JavaScript"; "Power Point" matches "PowerPoint") |
| `keywords` | 30 | How closely the résumé covers each requirement point of the job. A point (one line or list item) is compared as a whole: the share of its words the résumé has, where words the job repeats on every point ("the", "team") count for nothing and words on one point only count most. Each point is worth the same; `matched` lists the points the résumé covers at least half of, `missing` the others |
| `experience` | 20 | The résumé's years of work against the minimum asked ("5+ years of experience"): full marks at the minimum, part marks below it |

- A part the job gives nothing for is left out and the others share its weight (`match.weights` shows the weights used).
- The score depends on the job and the résumé only: no word lists, no other job ads and not the job's title take part,
  and what the résumé has that the job does not ask for earns nothing. Lead-in lines ending with ":" ("Strong expertise
  in:") are not points.
- When the job is given as text, `parseJobDescription(text)` (also exported) reads its title (a short first line), its
  skills ("Skills: a, b, c" lines or a skills section), its requirement points (the other lines, without headings), the
  years asked (a number of years followed by "experience" wins) and the education level asked.
- An `education` part (the résumé's highest level against the lowest level asked, "Associate degree or higher") is
  available but off by default: give it a weight to use it.

```ts
matchResume(resume, job, { weights: { skills: 40, keywords: 30, experience: 20, education: 10 } });
```

There is no word stemming: "managed" and "management" are different words. Treat the score as a way to sort and
explain, not as a decision.

### Options

```ts
await parseResume(input, {
  now: new Date("2026-01-01"), // "today" for current jobs and durations (default: the moment of parsing)
  format: "pdf",               // "pdf" | "docx" | "text"; by default the file's own bytes decide
  maxPages: 10,                // PDF pages read at most
  timeoutMs: 20000,            // longest a PDF may take to read
  includeText: true,           // whether `text` holds the whole résumé text
});
```

Pass `now` when you need repeatable results (tests, stored scores): "Present" jobs are measured up to it.

### Command line

```bash
npx resuma-parser cv.pdf                 # the parsed résumé as JSON
npx resuma-parser cv.pdf --no-text       # without the full text
npx resuma-parser a.pdf b.docx --compact # several files: a JSON array, one line
npx resuma-parser cv.pdf --ascii         # every non-ASCII character escaped (é): safe on any console
npx resuma-parser *.pdf --job ad.txt     # each résumé gets a "match" block; best match first
```

The exit code is 0 on success, 1 for wrong usage and 2 when a file could not be read at all. With the command-line
tool each result also carries the `file` it came from.

## What you get

Every field is always present. Text fields are `null` and lists are empty when the résumé gives nothing for them.

```jsonc
{
  "name": "Morgan Ellis",
  "headline": "Head Chef",                       // the short line under the name, when there is one
  "emails": ["morgan.ellis@example.com"],
  "phones": ["+1 503 555 0142"],
  "links": [{ "url": "linkedin.com/in/morgan-ellis-example", "kind": "linkedin" }],
  "location": "Portland, OR",
  "summary": "Chef with ten years in restaurant kitchens…",
  "skills": [
    { "name": "Menu costing", "group": "Kitchen" },   // from "Kitchen: Menu costing, Food safety"
    { "name": "Food safety", "group": "Kitchen" }
  ],
  "experience": [
    {
      "title": "Head Chef",
      "company": "Harbour Bistro",
      "location": "Portland, OR",
      "startDate": { "text": "Mar 2019", "year": 2019, "month": 3 },
      "endDate": null,
      "current": true,
      "durationMonths": 88,
      "description": ["Lead a kitchen team of 12 across two services a day"]
    }
  ],
  "totalExperienceYears": 11.5,                   // overlapping jobs counted once
  "education": [
    {
      "degree": "Associate of Applied Science",
      "level": "associate",                       // doctorate | master | bachelor | associate | diploma | certificate | secondary
      "field": "Culinary Arts",
      "institution": "Lakeside Community College",
      "location": null,
      "startDate": null,
      "endDate": { "text": "2013", "year": 2013, "month": null },
      "grade": null,
      "details": []
    }
  ],
  "projects": [{ "name": "…", "description": ["…"], "startDate": null, "endDate": null, "links": [] }],
  "certifications": [{ "name": "Food Safety Level 2", "issuer": "City Training Board", "date": { "text": "2022", "year": 2022, "month": null } }],
  "languages": [{ "name": "Spanish", "level": "Fluent" }],
  "sections": [{ "kind": "experience", "heading": "EXPERIENCE", "lines": ["…"], "page": 1 }],
  "text": "…the whole résumé in reading order…",
  "diagnostics": {
    "format": "pdf",
    "pages": 1,
    "lineCount": 19,
    "twoColumnPages": [],
    "bodyTextSize": 10,
    "confidence": { "name": 0.9, "contact": 1, "experience": 1, "education": 1, "skills": 0.9, "overall": 0.96 },
    "warnings": [],
    "elapsedMs": 85
  }
}
```

The full types are exported: `ResumeResult`, `Experience`, `Education`, `Skill`, `ResumeDate`, `ParseOptions` and the
rest. Hover over them in your editor for the meaning of each field.

- **Dates** keep the text as written plus `year` and `month` (1–12, or `null` when only a year or a season is written).
  A bare year counts from January when it starts a period and to December when it ends one. A job with a single date
  ("Supervisor 01/2014") gets a `startDate`, no `endDate` and no `durationMonths`.
- **`sections[].kind`**: `summary`, `experience`, `education`, `skills`, `projects`, `certifications`, `languages`,
  `awards`, `publications`, `volunteering`, `activities`, `interests`, `courses`, `references`, `personal` or `other` (a
  heading written like the others but in words the parser does not know). Sections without a dedicated field
  (awards, publications, volunteering…) are still here with their lines.
- **`diagnostics.confidence`** is a rule-based score from 0 to 1 per field, from how the value was found (for example a
  name written larger than the body text scores higher than one that is not; a job with a title, a company and dates
  scores higher than one with a title only). It is not a probability.

## How it works

1. **Read lines with their layout.** PDF: each piece of text keeps its position, size and font (bold or not); pieces on
   one baseline become a line, split into parts where a wide gap separates them (a date against the right margin). A page
   whose text falls into two blocks with a clear gap between them is read column by column. DOCX: one line per
   paragraph, with its style, boldness, size and indent; tab stops and table cells become parts. Plain text: leading
   spaces are an indent, wide gaps split parts.
2. **Find the headings.** A short line in capitals, bold, larger text or a heading style, using the usual heading words
   ("Experience", "Work History", "Education", "Skills"…). A plain line counts only when it holds nothing but such words,
   so a bold job title like "Sales Intern" is not a heading. Once some headings are known, lines that look exactly like
   them (same size, boldness and capitals, with heading-like space above) count too, in any words.
3. **Read each section.** Jobs are anchored on the line that carries their dates; the title and company sit on that line
   and the short lines next to it, above or below (learned from the first job and used for all). Company and title are
   told apart by which one is written next to a place, by organisation endings ("Inc", "Ltd", "University"…) and by
   "Title at Company". Education entries split where a second degree or school starts. Skills lists keep their group
   labels ("Languages:", or a bold line over a list) apart from the skill names.

## Accuracy

The full results, including a comparison with five other offline JavaScript résumé parsers, are in
[`ACCURACY.md`](ACCURACY.md). The main numbers:

Measured with the benchmark in [`bench/`](bench/README.md) on résumés kept on the author's machine (they are real
people's documents and are not in this repository).

**Public "Resume Dataset" (2,484 PDFs across 24 trades, from accounting to aviation to teaching).** The expected
answers come from the HTML each PDF was printed from.

| Field | Right |
|---|---|
| Files read (the one miss is an image-only PDF, reported with a warning) | 2,483 of 2,484 |
| Section headings found / headings found that are real | 97.4% / 96.7% |
| Jobs: start date found | 97.4% |
| Jobs: end date or "current" right | 85.0% |
| Jobs: number of jobs exactly right | 81.3% |
| Jobs: title exactly / title containing the expected one | 57.6% / 78.2% |
| Jobs: company | 41.9% (see the note below) |
| Total years of experience, within half a year | 97.8% |
| Education: degree / school / subject | 86.9% / 83.1% / 59.6% |
| Skills found when there is a skills section | 98.3% |
| Average time per résumé | about 65 ms on an idle laptop (most of it is the PDF reader); slower on a busy machine |

**9 hand-labelled real résumés** (varied one-column layouts: bold or larger headings, dates against the right margin,
"Label: value" skill lists, bullet-only sections, students without jobs).

| Field | Right |
|---|---|
| Name, e-mail, phone, location | 9/9, 9/9, 9/9, 2/2 |
| Sections expected that were found | 43/43 |
| Number of jobs (four of the nine list none) | 9/9 |
| Job title / company / start date | 10/10, 10/10, 6/6 |
| Education degree / school | 26/26, 23/23 |
| Skills found | 9/9 |

**28 résumés the rules were never tuned on.** Public template samples made with other tools: the 18 template previews
of [Reactive Resume](https://github.com/AmruthPillai/Reactive-Resume) (a web builder, 18 different people), the 9 theme
examples of [RenderCV](https://github.com/rendercv/rendercv) and one [Typst template](https://github.com/stuxf/basic-typst-resume-template)
example: 94 jobs and 37 schools. The expected answers were written from each PDF before any parser ran on it, with the
code frozen. The first run caught a new rule (telling title from company across a whole section) swapping them on
RenderCV's samples, so that rule was made more cautious; the numbers below are after that one correction, so they are no
longer fully independent of this set.

| Field | 0.1.1 | This version |
|---|---|---|
| Name / e-mail / phone | 89% / 100% / 100% | 89% / 100% / 100% |
| Number of jobs exactly right | 86% | 86% |
| Job title, exactly | 61% | 60% |
| Company, exactly | 50% | 61% |
| Job start date | 85% | 85% |
| School / degree | 89% / 86% | 89% / 86% |

Measured the same way on the same 28 files, OpenResume's parser (the best-known open-source JavaScript one) got 45% of
titles, 44% of companies and 65% of schools exactly; four other offline npm résumé parsers got under 5% of titles.

Read these numbers with care:

- The rules were tuned while looking at the dataset and the hand-labelled set, so those are not numbers on unseen
  résumés; the 28 above are the closest to that. The dataset results were
  steady between a 200-résumé sample used for tuning and the full set, but your own résumés may differ: label a few and
  run the benchmark (see [`bench/README.md`](bench/README.md)).
- Neither set has DOCX files, and the labelled set has no two-column pages: DOCX and two-column reading are checked
  mainly by the test suite's synthetic résumés.
- The dataset's PDFs print each job as one run of text ("Company Name City , State Title 01/2019 to 05/2020") and some
  education lines the same way, so company and title often cannot be told apart by layout there (where a damaged dash
  separates the company from its city, it now can). That is why company accuracy is lower on that set than on ordinary
  résumés.

## Limits

- **English headings, months and degree words.** Résumés in other languages get contact details, dates in numbers and
  layout-found sections, but not much else.
- **Text-based files only.** A scanned PDF (an image of a page) has no text to read; you get a warning, not OCR.
- **Old `.doc`, `.rtf`, `.odt` and images are not read.** Save them as PDF or DOCX.
- **Layouts it does not handle well:** more than two columns, text in images or curves, job lines where title, company
  and place run together without separators, very unusual date formats ("Q3 '19", day-first numeric dates are read for
  their month and year only), and names that are not near the top of the first page.
- **Company or title?** When a job line has two pieces and nothing tells them apart (no place, no "Inc"/"Ltd", no "at",
  and no pattern across the section's jobs), the first is taken as the title.
- **A place written as one word** (a country or city alone, "Remote" aside) is not recognised as a place, so on a line like
  "Company   Lisbon" it can be taken for a name.
- **Section names drawn as graphics** (rotated or in an image) leave no heading to find, so the jobs under them are missed.
- A bare year ("2019 – 2020") counts as January to December, which can overstate a short job's length.

## Privacy

resuma-parser reads only what you give it and sends nothing anywhere. Résumés hold personal data: keep them, the parsed results
and any benchmark output out of source control.

## Contributing and the playground

resuma-parser is open to contributions: see [CONTRIBUTING.md](CONTRIBUTING.md). To see what a change does, run the playground
from a clone:

```bash
npm install
npm run playground   # http://localhost:5178
```

Write a job description, drop in résumés (PDF, DOCX or text) and see each one's score and how it splits into skills,
requirement points and experience, the résumé as the parser read it, the sections found, the diagnostics and the raw
JSON. Edit anything under `src/` and save: the server restarts with your code, the page runs the same résumés again and
marks every value that changed. Résumés stay on your machine: the playground listens on 127.0.0.1 only and saves
nothing.

```bash
npm test           # unit and end-to-end tests on synthetic résumés (PDFs and DOCX files built by the tests)
npm run typecheck
npm run build      # dist/: ES module, CommonJS, type declarations and the CLI
npm run bench -- --dataset <folder> | --labels <labels.json>
```

The test suite builds its own résumés (fictional people, many trades) and never uses real ones.

## Licence

[MIT](LICENSE)
