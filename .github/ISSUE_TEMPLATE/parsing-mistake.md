---
name: Parsing mistake
about: A résumé (or a layout) that resuma-parser reads wrongly
labels: parsing
---

<!--
Never attach a real résumé or paste real personal details. Describe the layout, and if you can, attach a
synthetic résumé (an invented person, company and contact details) that shows the same problem.
-->

**What was read wrongly**
For example: the job title came out as the company, a section was missed, the dates of the second job are empty.

**What it should be**

**The layout**
- File type: PDF / DOCX / text
- Columns: one / two
- Where the dates sit: on the title line, right-aligned, on their own line…
- How headings look: capitals, bold, larger, underlined…

**Synthetic example**
Attach a made-up résumé that shows the problem, or paste the relevant lines with invented content.

**Output**
The relevant part of `npx resuma-parser your-synthetic-file.pdf --no-text`.

**resuma-parser version**
