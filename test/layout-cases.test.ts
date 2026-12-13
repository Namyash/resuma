import { describe, expect, it } from "vitest";
import { parseResume } from "../src/index.js";
import { NOW } from "./helpers/lines.js";
import { column, makePdf } from "./helpers/pdf.js";

/**
 * Job-history layouts that are easy to misread, run end to end through synthetic PDFs: date ranges wrapped onto the next
 * line, titles holding section words, damaged dashes, and centred headings.
 */

const HEADING = 12;
const jobsOf = async (lines: Parameters<typeof column>[0]) => (await parseResume(await makePdf([column(lines)]), { now: NOW })).experience;
const brief = (jobs: Awaited<ReturnType<typeof jobsOf>>) =>
  jobs.map((job) => ({ title: job.title, company: job.company, start: job.startDate?.text ?? null, end: job.endDate?.text ?? null, current: job.current }));

describe("job-history layouts that are easy to misread", () => {
  it("keeps a job's dates when its range wraps onto the next line, and reads 'Title · Company · dates' headings", async () => {
    const jobs = await jobsOf([
      { text: "Experience", size: HEADING, bold: true },
      "Senior Engineer · Example Pvt Ltd · Jan 2022 to",
      "present",
      { text: "Leads the verification team.", indent: 10 },
      "Engineer · Sample Labs · Jul 2020 –",
      "Dec 2021",
      { text: "Wrote the testbenches.", indent: 10 },
      "Analyst · Old Co · 2018 -",
      "Mar 2020",
      { text: "Education", size: HEADING, bold: true },
      "B.E. Electronics, Sample Institute, 2014 to 2018",
    ]);
    expect(brief(jobs)).toEqual([
      { title: "Senior Engineer", company: "Example Pvt Ltd", start: "Jan 2022", end: null, current: true },
      { title: "Engineer", company: "Sample Labs", start: "Jul 2020", end: "Dec 2021", current: false },
      { title: "Analyst", company: "Old Co", start: "2018", end: "Mar 2020", current: false },
    ]);
  });

  it("does not take a job title holding a section word for a heading, when its dates are on the next line", async () => {
    const jobs = await jobsOf([
      { text: "Experience", size: HEADING, bold: true },
      "SOFTWARE ENGINEER",
      "September 2012 to Current Company Name",
      { text: "Built the internal tools.", indent: 10 },
      "TECHNICAL PROJECT MANAGER",
      "January 2010 to September 2012 Company Name",
      { text: "Ran the delivery team.", indent: 10 },
      "CUSTOMER EXPERIENCE MANAGER",
      "2005 to 2009 Company Name",
      { text: "Education and Training", size: HEADING, bold: true },
      "2001 to 2005 B.Sc. Physics, Sample University",
    ]);
    expect(jobs.map((job) => [job.title, job.startDate?.text, job.endDate?.text ?? null])).toEqual([
      ["SOFTWARE ENGINEER", "September 2012", null],
      ["TECHNICAL PROJECT MANAGER", "January 2010", "September 2012"],
      ["CUSTOMER EXPERIENCE MANAGER", "2005", "2009"],
    ]);
  });

  it("reads jobs whose dates use a damaged dash (as some PDFs give back)", async () => {
    const jobs = await jobsOf([
      { text: "Experience", size: HEADING, bold: true },
      "Lead Analyst 09/2013 ï¼ Current Company Name",
      { text: "Reviewed the monthly reports.", indent: 10 },
      "Analyst 05/2010 ï¼ 08/2013 Company Name",
    ]);
    expect(jobs.map((job) => [job.startDate?.text, job.endDate?.text ?? null, job.current])).toEqual([
      ["09/2013", null, true],
      ["05/2010", "08/2013", false],
    ]);
  });

  it("still reads the sections of a résumé whose headings are centred and larger than the text", async () => {
    const result = await parseResume(
      await makePdf([
        column([
          { text: "SKILLS", size: 15, indent: 200 },
          "• Python, SQL",
          { text: "PROFESSIONAL EXPERIENCE", size: 15, indent: 140 },
          "Backend Developer",
          "Example Company, City | Nov 2025 – Present",
          { text: "• Built the APIs.", indent: 4 },
          { text: "EDUCATION", size: 15, indent: 200 },
          "• B.Sc. (IT) 2019 – 2024",
        ]),
      ]),
      { now: NOW },
    );
    expect(result.sections.map((section) => section.kind)).toEqual(["skills", "experience", "education"]);
    expect(brief(result.experience)).toEqual([{ title: "Backend Developer", company: "Example Company", start: "Nov 2025", end: null, current: true }]);
    // Nov 2025 to June 2026 (the test's today) is 8 months.
    expect(result.totalExperienceYears).toBe(0.7);
    expect(result.skills.map((skill) => skill.name)).toEqual(["Python", "SQL"]);
  });
});

