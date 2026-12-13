import { describe, expect, it } from "vitest";
import type { Line } from "../src/read/line.js";
import { bodyTextSize, sectionKindOf, sectionsOf } from "../src/extract/sections.js";
import { linesOf, NOW, withBold } from "./helpers/lines.js";

const kindsOf = (lines: Line[]) => sectionsOf(lines, bodyTextSize(lines), NOW).map((section) => `${section.kind}:${section.heading?.text ?? ""}`);

describe("sectionKindOf", () => {
  it.each([
    ["Professional Experience", "experience"],
    ["WORK HISTORY", "experience"],
    ["Volunteer Experience", "volunteering"],
    ["Academic Projects", "projects"],
    ["Education & Training", "education"],
    ["Licenses & Certifications", "certifications"],
    ["Technical Skills", "skills"],
    ["Languages", "languages"],
    ["Programming Languages", "skills"],
    ["Career Objective", "summary"],
    ["Hobbies", "interests"],
    ["Teaching Philosophy", null],
  ])("%s is %s", (heading, kind) => {
    expect(sectionKindOf(heading)).toBe(kind);
  });
});

describe("sectionsOf", () => {
  it("finds plain headings made only of section words, and nothing in ordinary lines", () => {
    const lines = linesOf(`
Sam Rivera
Summary
Line cook with five years in busy kitchens.
Experience
Line Cook   2019 - 2024
Education
Culinary Diploma, City College`);
    expect(kindsOf(lines)).toEqual(["top:", "summary:Summary", "experience:Experience", "education:Education"]);
  });

  it("does not take a bold job title that holds a section word for a heading", () => {
    const lines = withBold(
      linesOf(`
EXPERIENCE
Sales Intern
Sold things.`),
      [1],
    );
    expect(kindsOf(lines)).toEqual(["top:", "experience:EXPERIENCE"]);
  });

  it("learns how headings look and finds one in words it does not know", () => {
    const lines = withBold(
      linesOf(`
Pat Lee
EXPERIENCE
Teacher   2018 - 2022

EDUCATION
B.Ed., State University

TEACHING PHILOSOPHY
Every student can learn.`),
      [1, 3, 5],
    );
    expect(kindsOf(lines)).toContain("other:TEACHING PHILOSOPHY");
  });

  it("keeps a 'Group:' label written like body text inside its section", () => {
    const lines = linesOf(`
SKILLS
Programming Languages:
Python, Go`);
    expect(kindsOf(lines)).toEqual(["top:", "skills:SKILLS"]);
  });
});
