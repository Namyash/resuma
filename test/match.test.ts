import { describe, expect, it } from "vitest";
import { matchResume, parseJobDescription } from "../src/index.js";
import { educationAsked, yearsAsked } from "../src/match.js";
import { parseResumeText } from "../src/parse.js";
import { NOW } from "./helpers/lines.js";

/** A fictional warehouse supervisor's résumé. */
const resume = parseResumeText(
  `Jamie Ortiz
jamie@example.com

SKILLS
Equipment: Forklift, Pallet jack, Reach truck
Software: Microsoft Excel, SAP

EXPERIENCE
Warehouse Supervisor   Mar 2020 - Present
Northline Logistics
- Led a team of 15 handling inbound freight and cycle counts
Forklift Operator   2016 - 2020
Harbor Freightways
- Loaded trailers and kept the dock safe

EDUCATION
Associate of Applied Science in Logistics, Lakeside College, 2016`,
  { now: NOW },
);

const AD = `Warehouse Manager
We are looking for a warehouse manager with 5+ years of experience in logistics.
Required skills: Forklift, Inventory control, SAP, PowerPoint
Requirements
- Associate degree or higher
- Experience with cycle counts, inbound freight and dock safety
- Manage a team across two shifts`;

/** A résumé whose only content is a name and a skills line. */
const withSkills = (skills: string) => parseResumeText(`Taylor Morgan\nSKILLS\n${skills}`, { now: NOW });

describe("reading a job ad", () => {
  it("finds the title, skills, points, years and education level", () => {
    expect(parseJobDescription(AD)).toEqual({
      title: "Warehouse Manager",
      skills: ["Forklift", "Inventory control", "SAP", "PowerPoint"],
      requirements: [
        "We are looking for a warehouse manager with 5+ years of experience in logistics.",
        "Associate degree or higher",
        "Experience with cycle counts, inbound freight and dock safety",
        "Manage a team across two shifts",
      ],
      minYears: 5,
      minEducation: "associate",
    });
  });

  it.each([
    ["3+ years of hands-on experience", 3],
    ["Three to five years in retail", 3],
    ["A company with 50 years of history wants 2 years experience", 2],
    ["No experience needed", null],
  ])("reads the years asked in %s", (text, years) => {
    expect(yearsAsked(text)).toBe(years);
  });

  it.each([
    ["Bachelor's degree required; Master's preferred", "bachelor"],
    ["High school diploma or equivalent", "secondary"],
    ["Intermediate Excel skills", null],
    ["AWS certification is a plus", null],
  ])("reads the education asked in %s", (text, level) => {
    expect(educationAsked(text)).toBe(level);
  });
});

describe("matchResume", () => {
  it("scores skills, requirement points and years, and explains each", () => {
    const match = matchResume(resume, AD);
    expect(match.skills).toEqual({ score: 0.5, matched: ["Forklift", "SAP"], missing: ["Inventory control", "PowerPoint"] });
    expect(match.experience).toEqual({ score: 1, resumeYears: resume.totalExperienceYears, requiredYears: 5 });
    expect(match.keywords!.matched).toContain("Experience with cycle counts, inbound freight and dock safety");
    expect(match.keywords!.missing).toContain("Manage a team across two shifts");
    // The default weights: skills 50, keywords 30, experience 20; education is not scored unless given a weight.
    expect(match.weights).toEqual({ skills: 50, keywords: 30, experience: 20, education: 0 });
    expect(match.education).toBeNull();
    const expected = Math.round(match.skills!.score * 50 + match.keywords!.score * 30 + match.experience!.score * 20);
    expect(match.score).toBe(expected);
  });

  it("scores the education level when asked to", () => {
    const match = matchResume(resume, AD, { weights: { education: 10 } });
    expect(match.education).toEqual({ score: 1, resumeLevel: "associate", requiredLevel: "associate" });
    expect(match.weights).toEqual({ skills: 45.45, keywords: 27.27, experience: 18.18, education: 9.09 });
  });

  it("lists whole requirement points, skips lead-in lines, and lets words the job repeats count for nothing", () => {
    const scored = matchResume(withSkills("Kubernetes"), { requirements: ["Strong expertise in:", "Kubernetes with the team", "Python with the team"] });
    // "with", "the", "team" are on both points (weight 0): the résumé has all of the first point and none of the second.
    expect(scored.keywords).toEqual({ score: 0.5, matched: ["Kubernetes with the team"], missing: ["Python with the team"] });
  });

  it("does not turn a loose word of the job text into a requirement of its own", () => {
    const point = "Bachelor's degree in Electronics with strong SystemVerilog skills";
    const scored = matchResume(withSkills("SystemVerilog, Electronics"), { requirements: [point] });
    expect([...scored.keywords!.matched, ...scored.keywords!.missing]).toEqual([point]);
  });

  it("gives a one-point job equal word weights", () => {
    const scored = matchResume(withSkills("Kubernetes"), { requirements: ["Kubernetes and Python"] });
    // Nothing tells the three words apart inside one point, so each weighs the same: the résumé has 1 of 3.
    expect(scored.keywords!.score).toBe(0.33);
    expect(scored.score).toBe(33);
  });

  it("gives nothing for what the résumé has and the job does not ask for", () => {
    const job = { skills: ["Python"] };
    expect(matchResume(withSkills("Python, Rust, Go, Kubernetes, AWS"), job).score).toBe(matchResume(withSkills("Python"), job).score);
  });

  it("matches a skill written as one word on one side and two on the other, but not inside a longer word", () => {
    expect(matchResume(withSkills("Power Point, JavaScript"), { skills: ["PowerPoint", "Java"] }).skills).toMatchObject({ matched: ["PowerPoint"], missing: ["Java"] });
    expect(matchResume(withSkills("SystemVerilog, C++ and Node.js."), { skills: ["Verilog", "C++", "Node.js"] }).skills!.matched).toEqual(["C++", "Node.js"]);
  });

  it("gives part marks below the years asked for", () => {
    // The part's score is reported to two decimals.
    expect(matchResume(resume, { minYears: 20 }).experience!.score).toBeCloseTo((resume.totalExperienceYears ?? 0) / 20, 1);
  });

  it("shares a missing part's weight among the others", () => {
    expect(matchResume(resume, { skills: ["Forklift", "Welding"] })).toMatchObject({ score: 50, weights: { skills: 100, keywords: 0, experience: 0, education: 0 } });
  });

  it("uses the résumé's fields when its full text was not kept", () => {
    expect(matchResume({ ...resume, text: "" }, { skills: ["SAP"] }).skills!.matched).toEqual(["SAP"]);
  });

  it("says why there is no score", () => {
    expect(matchResume(resume, {})).toMatchObject({ score: null, reason: "nothing_to_compare" });
    expect(matchResume(parseResumeText(""), AD)).toMatchObject({ score: null, reason: "no_resume_text" });
  });
});
