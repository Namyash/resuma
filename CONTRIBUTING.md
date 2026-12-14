# Contributing to resuma-parser

Thanks for helping résumés get read better. resuma-parser is plain rules over the layout of a page, so most improvements are a
rule that handles a layout it got wrong. This guide shows how to find such a case, fix it, see the effect live, and send it.

## The one rule about résumés

Résumés are real people's documents. **Never commit a real résumé, its text, or output made from one**, not in tests,
issues, pull requests or screenshots. Use the playground and the benchmark on your own machine, and write a **synthetic**
résumé (an invented person and company) that shows the same layout when you add a test or report a problem.

## Set up

Node.js 22.13 or later.

```bash
git clone <your fork>
cd resuma-parser
npm install
npm test           # every test, all on synthetic résumés built by the tests
npm run typecheck
```

## See your change work: the playground

```bash
npm run playground
```

Open http://localhost:5178. Paste a job description (or use the sample), drop in résumés (PDF, DOCX or text) and look at:

- **the score** and how it splits into skills, requirement points and experience;
- **Résumé as read**: the person, jobs, education and skills as the parser understood them;
- **Match**: which skills and requirement points the résumé has and lacks;
- **Sections**, **Diagnostics** (warnings, confidence, two-column pages) and the raw **JSON**.

Now edit anything under `src/` and save. The server restarts with your code, the page runs the same résumés again, and
every value that changed is marked in yellow, with a list of the changes. Use **Pin as baseline** to compare several
edits against one starting point instead of only the previous run.

The playground listens on 127.0.0.1 only, keeps nothing on disk and sends nothing anywhere. Set another port with
`RESUMA_PARSER_PLAYGROUND_PORT=6000 npm run playground`.

## Check that it helps everywhere, not just on one résumé

A rule that fixes one résumé can break others. Before sending a change, run the benchmark on résumés you have locally
(see [bench/README.md](bench/README.md)):

```bash
npm run bench -- --dataset /path/to/resume-dataset --limit 200   # a public dataset with expected answers
npm run bench -- --labels /path/to/your-labels.json              # your own hand-labelled résumés
```

Put the numbers before and after your change in the pull request. Only the totals, never per-résumé output.

## How the code is laid out

| Folder | What it does |
|---|---|
| `src/read/` | Turns a PDF, DOCX or text file into lines with their layout (size, bold, position, column) |
| `src/extract/` | One file per part of a résumé: sections, contact details, experience, education, skills… |
| `src/match.ts` | The score of a résumé against a job description |
| `src/parse.ts` | Runs the readers and extractors and builds the result, on any platform |
| `src/parse-node.ts`, `src/browser.ts` | The Node and browser entry points: what input each takes and how each loads the PDF reader |
| `playground/` | The local page and its server |
| `site/` | The public demo page (`npm run build:site` builds it into `site-dist/`; the "Demo page" workflow publishes it) |
| `bench/` | Accuracy measurement on résumés kept outside the repository |
| `test/` | Unit and end-to-end tests on synthetic résumés |

## Rules for changes

- **No AI, no network, no word lists about any trade, company or person.** Only the general vocabulary résumés use
  (section headings, months, degree words, "present"). Prefer layout signals (size, bold, capitals, position, spacing)
  over words.
- **Fix the general shape of a problem**, not the one résumé you saw. Ask: would this rule also be right for a nurse's,
  a chef's and an engineer's résumé?
- **Every behaviour change comes with a test** on a synthetic résumé that fails without your change. End-to-end layout
  cases can be built as PDFs with the helpers in `test/helpers/pdf.ts`, and DOCX files with `test/helpers/docx.ts`.
- **Plain, readable code**, names that say what things do, and comments in everyday words that explain why.
- Never throw for a bad file: return the result with a warning.
- Note visible changes in `CHANGELOG.md` under "Unreleased".

## Sending a pull request

1. `npm run typecheck && npm test && npm run build && npm run build:site` pass.
2. The benchmark totals before and after are in the description (when your change touches parsing or scoring).
3. The pull request template's checklist is filled in.

## Reporting a parsing mistake

Open an issue with the "Parsing mistake" template. Describe the layout (one or two columns, where the dates sit, how
headings look) and, best of all, attach a synthetic résumé that shows it. Do not attach a real one.
