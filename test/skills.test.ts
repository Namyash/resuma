import { describe, expect, it } from "vitest";
import { skillsOf } from "../src/extract/skills.js";
import { linesOf, withBold } from "./helpers/lines.js";

describe("skillsOf", () => {
  it("separates the group label from the skill names", () => {
    const skills = skillsOf([{ lines: linesOf("Languages: Python, Go, SQL\nTools: Git; Docker") }]);
    expect(skills).toEqual([
      { name: "Python", group: "Languages" },
      { name: "Go", group: "Languages" },
      { name: "SQL", group: "Languages" },
      { name: "Git", group: "Tools" },
      { name: "Docker", group: "Tools" },
    ]);
  });

  it("starts a new group mid-line ('Scripting: TCL | Operating System: Linux')", () => {
    expect(skillsOf([{ lines: linesOf("• Scripting: TCL | Operating System: Linux") }])).toEqual([
      { name: "TCL", group: "Scripting" },
      { name: "Linux", group: "Operating System" },
    ]);
  });

  it("uses a bold line over a list as the group", () => {
    const lines = withBold(linesOf("Kitchen\nKnife work\nFood safety\nFront of house\nTable service"), [0, 3]);
    expect(skillsOf([{ lines }])).toEqual([
      { name: "Knife work", group: "Kitchen" },
      { name: "Food safety", group: "Kitchen" },
      { name: "Table service", group: "Front of house" },
    ]);
  });

  it("keeps short bracket notes, drops long ones, and drops sentences", () => {
    const lines = linesOf("• Verilog (RTL, FSMs), Python (automation, data processing, test scripts)\n• Strong communication skills developed over many years of client work");
    expect(skillsOf([{ lines }]).map((s) => s.name)).toEqual(["Verilog (RTL, FSMs)", "Python"]);
  });

  it("treats a lower-case explanation after a colon as a remark, not a group", () => {
    expect(skillsOf([{ lines: linesOf("AutoCAD: for floor plans and site drawings") }])).toEqual([{ name: "AutoCAD", group: null }]);
  });

  it("lists each skill once", () => {
    expect(skillsOf([{ lines: linesOf("Excel, excel, EXCEL, Word") }]).map((s) => s.name)).toEqual(["Excel", "Word"]);
  });
});
