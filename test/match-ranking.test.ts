import { describe, expect, it } from "vitest";
import { matchResume } from "../src/index.js";
import { parseResumeText } from "../src/parse.js";
import { NOW } from "./helpers/lines.js";

/**
 * End to end: fictional résumés from different trades scored against fictional job ads, as free text. Each résumé must
 * fit its own trade's job best, by a clear margin, and each score must be the weighted sum of its parts.
 */

const RESUMES = {
  nurse: `Robin Hale
robin.hale@example.com
SKILLS
Clinical: Patient assessment, Wound care, IV therapy, Medication administration
Systems: Epic, Microsoft Office
EXPERIENCE
Registered Nurse   Feb 2019 - Present
City General Hospital
- Assessed and cared for 6 patients per shift on a surgical ward
- Gave medication and IV therapy and kept patient records in Epic
EDUCATION
Bachelor of Science in Nursing, Lakeview University, 2018`,
  chef: `Sam Rivera
sam.rivera@example.com
SKILLS
Kitchen: Menu planning, Food safety, Butchery, Pastry
Management: Staff training, Inventory control
EXPERIENCE
Sous Chef   Jun 2017 - Present
Harbour Bistro
- Planned seasonal menus and trained a kitchen team of 8
- Kept food safety records and ran stock inventory
EDUCATION
Diploma in Culinary Arts, Riverside College, 2016`,
  developer: `Alex Kim
alex.kim@example.com
SKILLS
Languages: JavaScript, TypeScript, SQL
Frameworks: React, Node.js, Express
EXPERIENCE
Software Developer   Mar 2021 - Present
Brightside Apps
- Built React front-ends and REST APIs in Node.js and Express
- Designed SQL database schemas and wrote automated tests
EDUCATION
Bachelor of Science in Computer Science, State University, 2020`,
};

const JOBS = {
  nurse: `Staff Nurse
We need a registered nurse with 3+ years of experience on a hospital ward.
Required skills: Patient assessment, Wound care, IV therapy, Epic
Responsibilities
- Assess and care for patients on a surgical ward
- Give medication and IV therapy safely
- Keep accurate patient records`,
  chef: `Head Chef
We are hiring a head chef with 5+ years of experience in restaurant kitchens.
Required skills: Menu planning, Food safety, Staff training, Inventory control
Responsibilities
- Plan seasonal menus with local suppliers
- Train and lead the kitchen team
- Keep food safety records and control stock`,
  developer: `Full Stack Developer
We need a developer with 2+ years of experience building web applications.
Required skills: JavaScript, React, Node.js, SQL
Responsibilities
- Build React front-ends and REST APIs in Node.js
- Design SQL database schemas
- Write automated tests`,
};

type Trade = keyof typeof RESUMES;
const trades = Object.keys(RESUMES) as Trade[];

describe("matching résumés to job ads across trades", () => {
  const scores = Object.fromEntries(
    trades.map((person) => {
      const resume = parseResumeText(RESUMES[person], { now: NOW });
      return [person, Object.fromEntries(trades.map((job) => [job, matchResume(resume, JOBS[job])]))];
    }),
  ) as Record<Trade, Record<Trade, ReturnType<typeof matchResume>>>;

  it.each(trades)("the %s fits their own trade's job best, by a clear margin", (person) => {
    const own = scores[person][person].score!;
    const others = trades.filter((job) => job !== person).map((job) => scores[person][job].score!);
    expect(own).toBeGreaterThanOrEqual(70);
    expect(own - Math.max(...others)).toBeGreaterThanOrEqual(30);
  });

  it.each(trades)("the %s's score is the weighted sum of its parts", (person) => {
    for (const job of trades) {
      const match = scores[person][job];
      const sum = (match.skills?.score ?? 0) * 50 + (match.keywords?.score ?? 0) * 30 + (match.experience?.score ?? 0) * 20;
      // The parts are reported to two decimals, so the rebuilt sum may differ from the score by a point.
      expect(Math.abs(sum - match.score!)).toBeLessThanOrEqual(1);
    }
  });

  it("lists what a candidate from another trade lacks", () => {
    const match = scores.chef.nurse;
    expect(match.skills!.missing).toEqual(["Patient assessment", "Wound care", "IV therapy", "Epic"]);
    expect(match.keywords!.missing.length).toBeGreaterThan(0);
  });

  it("gives part marks for experience below the minimum", () => {
    // The nurse started in Feb 2019; the chef ad asks for 5 years: more than 5 years by June 2026, so full marks.
    expect(scores.nurse.chef.experience).toMatchObject({ score: 1, requiredYears: 5 });
    // The developer started in Mar 2021: about 5.3 years against the nurse ad's 3, so full marks too.
    expect(scores.developer.nurse.experience!.score).toBe(1);
  });
});
