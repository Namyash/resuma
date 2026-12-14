# Changelog

All notable changes to this project are written here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [0.3.0] - 2026-12-14

### Changed

- **Renamed to resuma-parser.** Install with `npm install resuma-parser` and import from `"resuma-parser"` (or
  `"resuma-parser/browser"`); the command-line tool is `npx resuma-parser cv.pdf`. The code and its output are the
  same as 0.2.0. Versions up to 0.2.0 were published as `resuma`, which is now deprecated and points here. The
  repository moved to https://github.com/Namyash/resuma-parser and the demo page to
  https://namyash.github.io/resuma-parser/.
- The playground's port setting is now `RESUMA_PARSER_PLAYGROUND_PORT`.

## [0.2.0] - 2026-12-13

### Added

- **Runs in web pages.** `resuma/browser` (picked automatically by bundlers through the package's "browser" export)
  parses a File, Blob, Uint8Array or ArrayBuffer inside the page, with nothing sent anywhere. The PDF reader loads on
  the first PDF and runs on the page's thread, so there is no worker file to host.
- **A demo page** at https://namyash.github.io/resuma/, built from `site/` with `npm run build:site` and published by
  the "Demo page" workflow: drop a résumé to see what is read from it, compare it with a job ad, and see the JSON.

### Changed

- Word files are unpacked with the decompression built into browsers and Node (`DecompressionStream`) instead of
  Node's zlib, so one reader serves both; the size limit per file is kept. Nothing changes for Node users.

## [0.1.2] - 2026-12-13

### Added

- `ACCURACY.md`: how accurate resuma is on five sets of résumés, including 28 it was never tuned on, and how it compares
  with five other offline JavaScript résumé parsers. Totals only; no résumé text.

### Fixed

Found by testing on public résumé templates the rules had never seen (LaTeX, Typst and web-builder samples). Each fix is
a rule about layout, not about any template, and comes with a test.

- A date range whose dash is drawn as a shape, not written as a character ("Sep. 2023 Mar. 2024", "Mar. 2021 Present"),
  is read as a range. Only dates with months pair this way, so "2019 2021" stays two years.
- A job dated with a list of dates ("Summer 2012 and 2013") is found, starting at the first one.
- Bullets in front of each job's company line, with finer bullets holding the details ("• Company   City" / "Title
  Dates" / "◦ what was done"), are read as entry markers, so those jobs are found with their dates.
- A line that starts left of the line above, or is set in another text size, is no longer taken for a wrapped
  continuation of it; the letter width used for that check no longer counts the gap before a right-aligned city or date.
- A large name with a small tagline tucked under it is read as two lines ("Jordan Avery" and "Payroll Specialist"), not
  one line mixing both.
- Running headers and footers repeated on every page ("date · name · Résumé · 2") are left out instead of being read as
  part of a job.
- Company names keep a legal form after a comma ("Northwind Co., Ltd.") and their full stop ("Contoso Corp."); a name
  ending in a legal form is no longer taken for a "City, Region" place.
- Icon characters in front of a job's dates or place ("z July 2019", "* Springfield, IL") are dropped, and a short name
  ending in "!" ("Contoso!") counts as a heading, not a sentence.
- When a section writes "COMPANY | TITLE" for every job, the titles are found from the section as a whole: titles share
  words from job to job while employers' names rarely do. This only decides when one side shares words and the other
  shows nothing (no shared words, no name written twice); otherwise each job's own heading decides, as before.
- "Title (Company)" is split when a section writes at least two jobs that way with different names in the brackets; a
  single "(Contract)"-style note stays part of the title.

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
