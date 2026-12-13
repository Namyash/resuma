import { describe, expect, it } from "vitest";
import { degreeLevelOf, educationOf } from "../src/extract/education.js";
import { linesOf, NOW } from "./helpers/lines.js";

const brief = (text: string) => educationOf(linesOf(text), NOW).map((entry) => [entry.degree, entry.level, entry.field, entry.institution, entry.endDate?.year ?? null, entry.grade]);

describe("degreeLevelOf", () => {
  it.each([
    ["Ph.D. in Chemistry", "doctorate"],
    ["MBA", "master"],
    ["PG Diploma in Design", "master"],
    ["B.Sc. Nursing", "bachelor"],
    ["BS in Biology", "bachelor"],
    ["Associate of Applied Science", "associate"],
    ["High School Diploma", "secondary"],
    ["Class XII", "secondary"],
    ["Diploma in Plumbing", "diploma"],
    ["Be a team player", null],
  ])("%s is %s", (text, level) => {
    expect(degreeLevelOf(text)).toBe(level);
  });
});

describe("educationOf", () => {
  it("reads degree, subject, school, dates and grade written degree first", () => {
    expect(brief("Bachelor of Science in Nursing   2015 – 2019\nState University, Springfield | GPA: 3.7/4.0")).toEqual([
      ["Bachelor of Science", "bachelor", "Nursing", "State University", 2019, "GPA: 3.7/4.0"],
    ]);
  });

  it("reads entries written school first", () => {
    expect(
      brief(`
Lakeside College   2018 - 2021
Associate of Arts, Graphic Design
Northside High School   2018
High School Diploma`),
    ).toEqual([
      ["Associate of Arts", "associate", "Graphic Design", "Lakeside College", 2021, null],
      ["High School Diploma", "secondary", null, "Northside High School", 2018, null],
    ]);
  });

  it("keeps a wrapped school name with its entry", () => {
    // The first line is the longest, so it reaches the column's edge and the next one carries it on.
    expect(brief("Bachelor of Arts in History and Political Science, Riverside Community\nCollege, 2012").map((e) => e[3])).toEqual(["Riverside Community College"]);
  });

  it("reads grades written after the number", () => {
    expect(brief("• M.Sc. (Physics): 9.1 CGPA")[0]?.[5]).toBe("9.1 CGPA");
  });

  it("names what was studied when there are no degree words", () => {
    expect(brief("Westside Technical College | Welding Coursework")).toEqual([["Welding Coursework", null, null, "Westside Technical College", null, null]]);
  });

  it("does not take a 'Label: value' line for the school", () => {
    expect(brief("SSC (Board): 92%\nRoll Number: 12345").map((e) => e[3])).toEqual([null]);
  });
});
