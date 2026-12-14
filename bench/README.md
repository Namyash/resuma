# Benchmark

Measures how often resuma-parser gets each field right on résumés **kept on your own machine**. Résumés are real people's
documents: never add them, their text or the benchmark's detailed output to this repository. `bench/out/` (per-résumé
misses) and `bench/local/` (your own scratch scripts) are git-ignored for that reason.

## The public "Resume Dataset" layout

A folder holding `Resume/Resume.csv` (columns `ID, Resume_str, Resume_html, Category`) and one PDF per row at
`data/data/<Category>/<ID>.pdf`. Each PDF was printed from its row's HTML, and the HTML tags mark the section titles,
job titles, companies, dates, degrees and schools, so they serve as the expected answers (`bench/resume-dataset.ts`).

```bash
npm run bench -- --dataset "/path/to/archive"              # every résumé (about 2,500; a few minutes)
npm run bench -- --dataset "/path/to/archive" --limit 200  # an even spread of 200, for quick checks
```

What each line means:

| Line | Right when |
|---|---|
| `sectionRecall` / `sectionPrecision` | a section title in the HTML was found as a heading / a heading found is a title in the HTML |
| `jobCount` | the number of jobs found equals the HTML's |
| `jobStart` | a job with the same start month and year was found |
| `jobEnd`, `jobTitleExact`, `jobTitleLoose`, `jobCompany` | for jobs matched by their start date: the end (or "current") matches; the title is the same / one contains the other as whole words; the company is the same |
| `years` | total years of experience within half a year of the HTML's dates |
| `eduDegree`, `eduInstitution`, `eduField` | some education entry's degree / school / subject contains the HTML's, or the other way round |
| `skills` | a résumé with a skills section gives at least one skill |

This dataset's PDFs print each job as one run of text ("Company Name City , State Title 01/2019 to 05/2020"), so the
company and the title cannot be told apart by layout: expect low `jobCompany` there. It is also one family of templates,
so check accuracy on your own varied résumés too.

## Your own hand-labelled résumés

Write a labels file **outside the repository**, next to your résumés:

```json
{
  "folder": "/path/to/resumes",
  "resumes": [
    {
      "file": "someone.pdf",
      "nameWords": ["Firstname", "Lastname"],
      "email": true,
      "phone": true,
      "location": true,
      "skills": true,
      "sections": ["summary", "experience", "education", "skills"],
      "jobs": [{ "title": "Store Manager", "company": "Example Retail", "start": "Mar 2019" }],
      "education": [{ "degree": "Bachelor of Science", "institution": "Example University" }]
    }
  ]
}
```

Contact details are only marked present or absent, so the file never needs to hold them. Then run
`npm run bench -- --labels /path/to/labels.json`. Write the labels from the résumé itself, not from resuma-parser's output.
