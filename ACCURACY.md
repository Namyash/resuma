# How accurate is resuma-parser?

Versions up to 0.2.0 were published under the name `resuma`; the version numbers below are the same releases.

Every number here was measured on PDFs on the author's machine. Nothing in this file holds a résumé's text or contact
details: only totals. The résumés of real people were never copied into this repository.

## The short answer

- **Contact details, dates, schools and degrees** are read well on most layouts: 85–100% on résumés resuma-parser was never
  tuned on.
- **Job titles and companies** are the hard part: about 60% exactly right on unseen résumés, more on plain one-column
  layouts, less on designed templates. Use the result with a person checking it, not for automatic rejection.
- **It never crashed** on any of the 2,603 PDFs tried, and it makes no network connection.
- **Of the free, offline JavaScript résumé parsers** tested below, it scored highest on nearly every field.

## The test sets

| Set | Résumés | Made with | Used while writing the rules? |
|---|---|---|---|
| **Unseen templates** | 28 (94 jobs, 37 schools) | the 18 template previews of [Reactive Resume](https://github.com/AmruthPillai/Reactive-Resume) (a web builder), the 9 theme examples of [RenderCV](https://github.com/rendercv/rendercv) and one [Typst template](https://github.com/stuxf/basic-typst-resume-template) example | No (see "How the unseen set was run") |
| **Made-up résumés** | 60 (10 invented people × 6 common layouts) | a generator written before any parser ran on them | No rule was written for them |
| **LaTeX templates** | 22 (13 with real content, 9 placeholder or graphic-only, used for the crash check) | sample PDFs of [Awesome-CV](https://github.com/posquit0/Awesome-CV), [moderncv](https://github.com/xdanaux/moderncv), [AltaCV](https://github.com/liantze/AltaCV), [latexcv](https://github.com/jankapunkt/latexcv), [Deedy](https://github.com/deedy/Deedy-Resume), [sb2nov](https://github.com/sb2nov/resume) and OpenResume's two examples | Yes: the 0.1.2 fixes were found on them |
| **Hand-labelled** | 9 real people's résumés | various | Yes |
| **Public "Resume Dataset"** | 2,484 PDFs across 24 trades | one family of templates; answers from the HTML each PDF was printed from | Yes |

The expected answers for the first three sets were written by reading each PDF, before running any parser on it.

### How the unseen set was run

1. The code was frozen and a fingerprint of it recorded.
2. The 28 PDFs were downloaded and their expected answers written from the PDFs' text.
3. Every parser ran once.

That first run showed one new 0.1.2 rule, which tells title from company across a whole section, swapping them on all
RenderCV samples: their employers share a word ("… Research") while the same title repeats. The rule was then made more
cautious: it only acts when one side shares words and the other shows nothing at all. The numbers below are after that
one correction, so this set is no longer fully independent. The next check should use résumés nobody has looked at yet.

## The parsers compared

| Parser | Version | How it reads | What happened |
|---|---|---|---|
| **resuma-parser** | 0.1.2 and 0.1.1 | PDF positions, fonts and wording rules | no failures |
| **OpenResume** | source from npm `open-resume@0.1.0` | PDF positions and scoring rules (the parser of [OpenResume](https://github.com/xitanggg/open-resume)) | no failures; it is part of a web app, so its parser was run from its source |
| **resume-parser-ats** | 1.2.3 | OpenResume's method on plain text | its old PDF reader failed at random on Node 22 on half of the made-up PDFs (the same file worked on another try); 1 failure in the dataset |
| **pdf-resume-parser** | 1.0.5 | plain text and word lists | the same random failures on the made-up PDFs; its main file needs a workaround to load |
| **simple-resume-parser** | 1.1.8 | plain text from an outside program (`pdftotext`) | **downloads GitHub and LinkedIn pages linked in a résumé** while parsing; returns sections as raw text, so no jobs or schools |
| **resume-parser** | 1.1.0 | the same as simple-resume-parser | **crashes on every PDF** after a fresh install (a dependency changed) |

Parsers that send the résumé to an AI service were not tested. Each parser ran in its own process with every network
connection blocked and counted.

**How a field is scored.** Names and job titles are compared case-blind with punctuation ignored. "Exactly" means the
same words; "one containing the other" allows extra words on either side. A job's title, company or start date counts
as found when any job the parser returned has it. A school or degree counts when one contains the other.

## Results

### Unseen templates (28)

| Field | resuma-parser 0.1.2 | resuma-parser 0.1.1 | OpenResume | resume-parser-ats | pdf-resume-parser | simple-resume-parser |
|---|---|---|---|---|---|---|
| Name | 89.3% | 89.3% | 82.1% | 92.9% | 0.0% | 89.3% |
| E-mail | 100.0% | 100.0% | 78.6% | 10.7% | 82.1% | 100.0% |
| Phone | 100.0% | 100.0% | 0.0% | 16.7% | 94.4% | 100.0% |
| Number of jobs exactly right | 85.7% | 85.7% | 64.3% | 0.0% | 0.0% | 0.0% |
| Job title, exactly | 59.6% | 60.6% | 44.7% | 0.0% | 0.0% | 0.0% |
| Job title, one containing the other | 59.6% | 63.8% | 58.5% | 0.0% | 0.0% | 0.0% |
| Company, exactly | 60.6% | 50.0% | 43.6% | 0.0% | 0.0% | 0.0% |
| Company, one containing the other | 60.6% | 51.1% | 84.0% | 0.0% | 0.0% | 0.0% |
| Job start date | 85.1% | 85.1% | 72.3% | 4.3% | 0.0% | 0.0% |
| School | 89.2% | 89.2% | 64.9% | 32.4% | 0.0% | 0.0% |
| Degree | 86.5% | 86.5% | 70.3% | 21.6% | 0.0% | 0.0% |
| Files it failed on | 0/28 | 0/28 | 0/28 | 0/28 | 0/28 | 0/28 |

`resume-parser` was left out of this run: it crashed on every file of the other four sets.

### Made-up résumés (60)

| Field | resuma-parser 0.1.2 | resuma-parser 0.1.1 | OpenResume | resume-parser-ats | pdf-resume-parser | simple-resume-parser | resume-parser |
|---|---|---|---|---|---|---|---|
| Name | 100.0% | 100.0% | 83.3% | 50.0% | 0.0% | 83.3% | 0.0% |
| E-mail | 100.0% | 100.0% | 100.0% | 0.0% | 30.0% | 100.0% | 0.0% |
| Phone | 100.0% | 100.0% | 20.0% | 0.0% | 15.0% | 50.0% | 0.0% |
| Number of jobs exactly right | 98.3% | 96.7% | 66.7% | 0.0% | 0.0% | 0.0% | 0.0% |
| Job title, exactly | 98.6% | 91.3% | 41.3% | 0.0% | 0.0% | 0.0% | 0.0% |
| Company, exactly | 81.2% | 71.7% | 16.7% | 0.0% | 0.0% | 0.0% | 0.0% |
| Company, one containing the other | 81.2% | 71.7% | 44.9% | 0.0% | 0.0% | 0.0% | 0.0% |
| Job start date | 84.8% | 84.8% | 66.7% | 7.2% | 0.0% | 0.0% | 0.0% |
| School | 81.9% | 81.9% | 61.1% | 22.2% | 13.9% | 0.0% | 0.0% |
| Degree | 83.3% | 83.3% | 61.1% | 12.5% | 6.9% | 0.0% | 0.0% |
| Skills found | 100.0% | 100.0% | 80.4% | 0.0% | 1.5% | 100.0% | 0.0% |
| Files it failed on | 0/60 | 0/60 | 0/60 | 30/60 | 30/60 | 0/60 | 60/60 |

### LaTeX templates (22, used to find the 0.1.2 fixes)

| Field | resuma-parser 0.1.2 | resuma-parser 0.1.1 | OpenResume | resume-parser-ats | pdf-resume-parser | simple-resume-parser | resume-parser |
|---|---|---|---|---|---|---|---|
| Name | 53.8% | 38.5% | 30.8% | 15.4% | 0.0% | 23.1% | 0.0% |
| E-mail | 100.0% | 100.0% | 36.4% | 9.1% | 63.6% | 100.0% | 0.0% |
| Phone | 71.4% | 71.4% | 28.6% | 14.3% | 42.9% | 42.9% | 0.0% |
| Job title, exactly | 65.6% | 44.3% | 52.5% | 3.3% | 0.0% | 0.0% | 0.0% |
| Company, exactly | 60.7% | 32.8% | 42.6% | 0.0% | 0.0% | 0.0% | 0.0% |
| Company, one containing the other | 65.6% | 41.0% | 60.7% | 0.0% | 0.0% | 0.0% | 0.0% |
| Job start date | 87.8% | 43.9% | 58.5% | 4.9% | 0.0% | 0.0% | 0.0% |
| School | 57.1% | 57.1% | 47.6% | 9.5% | 23.8% | 0.0% | 0.0% |
| Degree | 73.3% | 73.3% | 73.3% | 26.7% | 26.7% | 0.0% | 0.0% |
| Files it failed on | 0/22 | 0/22 | 0/22 | 0/22 | 0/22 | 0/22 | 22/22 |
| Network connections tried | 0 | 0 | 0 | 0 | 0 | 7 | 0 |

Some latexcv samples have a damaged text layer (dates and the "fi" in "Scientific" are missing from the PDF's text), so
no text-based parser can get those fields; they lower every column equally.

### Hand-labelled real résumés (9)

| Field | resuma-parser 0.1.2 | resuma-parser 0.1.1 | OpenResume | resume-parser-ats | pdf-resume-parser | simple-resume-parser | resume-parser |
|---|---|---|---|---|---|---|---|
| Name | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 22.2% | 0.0% |
| Phone | 100.0% | 100.0% | 77.8% | 11.1% | 88.9% | 22.2% | 0.0% |
| Job title, exactly | 100.0% | 100.0% | 20.0% | 20.0% | 0.0% | 0.0% | 0.0% |
| Company, one containing the other | 100.0% | 100.0% | 40.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| School | 100.0% | 100.0% | 26.1% | 34.8% | 60.9% | 0.0% | 0.0% |
| Files it failed on | 0/9 | 0/9 | 0/9 | 0/9 | 0/9 | 0/9 | 9/9 |

resuma-parser's rules were tuned on these nine, so its 100% is not a fair comparison.

### Public "Resume Dataset" (2,484)

| Field | resuma-parser 0.1.2 | resuma-parser 0.1.1 | OpenResume | resume-parser-ats | pdf-resume-parser | simple-resume-parser | resume-parser |
|---|---|---|---|---|---|---|---|
| Number of jobs exactly right | 81.3% | 81.4% | 2.0% | 1.5% | 0.6% | 0.0% | 0.0% |
| Job title, exactly | 55.5% | 55.1% | 12.7% | 4.4% | 0.2% | 0.0% | 0.0% |
| Job title, one containing the other | 76.2% | 76.0% | 13.5% | 20.8% | 0.5% | 0.0% | 0.0% |
| Company, exactly | 44.1% | 44.1% | 1.7% | 0.0% | 0.0% | 0.0% | 0.0% |
| Company, one containing the other | 62.3% | 62.9% | 3.7% | 0.0% | 0.0% | 0.0% | 0.0% |
| Job start date | 97.5% | 97.5% | 1.7% | 23.0% | 0.4% | 0.0% | 0.0% |
| School | 83.1% | 83.1% | 5.8% | 41.0% | 42.2% | 0.0% | 0.0% |
| Degree | 86.9% | 86.9% | 8.4% | 36.4% | 29.4% | 0.0% | 0.0% |
| Skills found | 98.3% | 98.3% | 92.8% | 0.0% | 80.5% | 96.1% | 0.0% |
| Files it failed on | 0/2484 | 0/2484 | 0/2484 | 1/2484 | 0/2484 | 0/2484 | 100/100 |
| Network connections tried | 0 | 0 | 0 | 0 | 0 | 18 | 0 |

These PDFs print each job as one run of text ("Company Name City , State Title 01/2019 to 05/2020"), which every parser
finds hard; resuma-parser's rules were tuned on this set, so its lead here is not a fair comparison. The 0.1.2 fixes leave it
about where 0.1.1 was: their gains are on designed and unseen layouts. `resume-parser` ran on an even spread of 100 only.
The benchmark in [`bench/`](bench/README.md), which scores jobs matched by their start dates, gives the figures in the
README.

## Repeating these measurements

- **The public dataset and your own labelled résumés:** `npm run bench` (see [`bench/README.md`](bench/README.md)).
- **The comparison with other parsers** was run from a separate folder, not in this repository: it bundles other
  projects' code under licences that cannot be mixed into this one (OpenResume is AGPL), and its answer sheets for
  public templates hold their authors' contact details. Its method is the one described above.
