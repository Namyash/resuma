# Changelog

All notable changes to this project are written here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.1] - 2026-12-13

### Changed

- The package now links to its GitHub repository, issue tracker and home page, so the npm page shows where to report
  a parsing mistake or send a fix. No code changes.

## [0.1.0] - 2026-12-12

First version.

### Added

- `parseResume(input, options)` for PDF, DOCX and plain-text résumés given as a file path, `Buffer`, `Uint8Array` or
  `ArrayBuffer`, and `parseResumeText(text, options)` for text you already have. Both never throw for a bad file: the
  reason is in `diagnostics.warnings`.
- PDF reading with positions (pdfjs-dist): lines rebuilt from text placement, two-column pages read column by column,
  right-aligned dates kept as separate pieces, bold fonts and text sizes used to find headings, link annotations read
  (a "LinkedIn" word linked to a profile), spaces written as separate PDF objects kept, and UTF-8 text that a PDF stored
  as Latin-1 repaired (a dash that lost its last byte, "ï¼", standing alone becomes a dash).
- Better reading of job histories: a date range wrapped onto the next line
  ("… · Jan 2022 to" / "present") is joined; "Title · Company · dates" headings; inside an experience section a line
  like "TECHNICAL PROJECT MANAGER" whose next line starts with dates is a job title, not a heading; a line indented
  inside a section and no larger than the text is one of its points, not a heading; "continuing" means still going and
  "Jan’ 2020" is read.
- DOCX reading without extra dependencies: paragraph styles, bold, sizes, indents, tab-separated dates, table rows,
  headers and hyperlinks.
- Extractors for name, headline, e-mails, phones, links (with their site kind), location, summary, skills (with group
  labels kept apart), work experience (title, company, location, dates, current, duration, description), total years of
  experience (overlapping jobs counted once), education (degree, level, field, institution, location, dates, grade),
  projects, certifications and languages, plus the list of sections found.
- `diagnostics`: file format, pages, two-column pages, body text size, rule-based confidence per field, warnings and time
  taken.
- `matchResume(resume, job, options)`: a 0–100 score of a résumé against a job ad (text or structured fields): skills
  (50), requirement points each compared as a whole with word weights from the job's own points (30), and years of
  experience (20), each with what matched and what is missing. An education-level
  part is available with a custom weight. `parseJobDescription(text)` reads a job ad's title, skills, requirement points,
  years and education level.
- `resuma` command-line tool: `npx resuma cv.pdf` prints JSON; `--no-text`, `--ascii` (safe on any console) and
  `--compact`; `--job <file>` scores each résumé against a job ad and lists the best match first; exit code 2 when a
  file cannot be read.
- ES module and CommonJS builds with TypeScript types.
- A playground for contributors (`npm run playground`): a local page to write a job description, drop in résumés and
  see the score breakdown, the résumé as read, the sections, the diagnostics and the JSON. Saving a change under `src/`
  restarts the server, runs the same résumés again and marks every value that changed since the previous run or a
  pinned baseline. It listens on 127.0.0.1 only and saves nothing.
- `CONTRIBUTING.md`, a CI workflow (type-check, tests, build, and loading the packed library from ESM and CommonJS on
  Node 22 and 24), and issue and pull-request templates.
- A benchmark (`npm run bench`) for résumés kept on your own machine: the public "Resume Dataset" layout and
  hand-labelled files.
