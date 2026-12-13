import { describe, expect, it } from "vitest";
import { certificationsOf } from "../src/extract/certifications.js";
import { languagesOf } from "../src/extract/languages.js";
import { continuesLine, listItems } from "../src/extract/lists.js";
import type { Line } from "../src/read/line.js";
import { projectsOf } from "../src/extract/projects.js";
import { linesOf, NOW } from "./helpers/lines.js";

describe("listItems", () => {
  it("joins a wrapped item and starts a new one at each bullet", () => {
    expect(listItems(linesOf("• Forklift licence, valid in all\n  states and on site\n• First aid"))).toEqual(["Forklift licence, valid in all states and on site", "First aid"]);
  });
});

describe("continuesLine", () => {
  // A long line that reaches its column's right edge, as a wrapped paragraph's line does.
  const reachingEdge: Line = { text: "Built the weekly sales dashboard used by sixty store managers in the region", parts: [{ text: "Built the weekly sales dashboard used by sixty store managers in the region", left: 72, right: 560 }], size: 10, bold: false, left: 72, right: 560, columnRight: 576, gapAbove: 0.2, page: 1, column: 0, styleHeading: false };
  const lineAt = (text: string, left: number, right: number, size = 10, parts = [{ text, left, right }]): Line => ({ ...reachingEdge, text: parts.map((p) => p.text).join(" | "), parts, left, right, size });

  it("takes a line at the paragraph's margin after one that reached the edge as wrapped", () => {
    expect(continuesLine(reachingEdge, lineAt("Forecast demand within five percent", 72, 260))).toBe(true);
  });

  it("does not take a line in another text size, or one starting left of the line above, as wrapped", () => {
    expect(continuesLine(reachingEdge, lineAt("Contoso Ltd", 72, 140, 11))).toBe(false);
    expect(continuesLine(reachingEdge, lineAt("Contoso Ltd", 47, 115))).toBe(false);
  });

  it("measures letters on the first piece, not across the gap before a piece pushed to the right", () => {
    const companyAndCity = lineAt("x", 72, 560, 10, [{ text: "Contoso", left: 72, right: 110 }, { text: "Portland, OR", left: 500, right: 560 }]);
    const shortAbove = { ...reachingEdge, right: 470 };
    expect(continuesLine(shortAbove, companyAndCity)).toBe(false);
  });
});

describe("certificationsOf", () => {
  it("splits name, issuer and date and drops course lengths", () => {
    expect(certificationsOf(linesOf("• Food Safety Level 2 – City Training Board (2022)\n• CPR and First Aid (16 hrs) | Red Cross"), NOW)).toEqual([
      { name: "Food Safety Level 2", issuer: "City Training Board", date: { text: "2022", year: 2022, month: null } },
      { name: "CPR and First Aid", issuer: "Red Cross", date: null },
    ]);
  });

  it("reads 'issued by'", () => {
    expect(certificationsOf(linesOf("Certified Bookkeeper issued by National Bookkeepers Guild"), NOW)[0]).toMatchObject({ name: "Certified Bookkeeper", issuer: "National Bookkeepers Guild" });
  });

  it("does not take a sentence about a certificate for one", () => {
    expect(certificationsOf(linesOf("Forklift Operator Licence\nTopics: loading, safety checks, inspections, and moving pallets in tight aisles."), NOW).map((c) => c.name)).toEqual([
      "Forklift Operator Licence",
    ]);
  });
});

describe("languagesOf", () => {
  it("reads names with their levels in several ways of writing them", () => {
    expect(languagesOf(linesOf("English (Native), Spanish – B2\nGerman: Basic\nFrench, conversational"))).toEqual([
      { name: "English", level: "Native" },
      { name: "Spanish", level: "B2" },
      { name: "German", level: "Basic" },
      { name: "French", level: "conversational" },
    ]);
  });
});

describe("projectsOf", () => {
  it("reads projects written like jobs", () => {
    const projects = projectsOf(linesOf("Community Garden Website   2023\n- Built the booking page\nInventory Tracker\n- Tracked stock for a bakery\n  github.com/example/tracker"), NOW);
    expect(projects.map((p) => [p.name, p.description.length, p.links])).toEqual([
      ["Community Garden Website", 1, []],
      ["Inventory Tracker", 1, ["github.com/example/tracker"]],
    ]);
  });

  it("takes each bullet's lead as the name when the section is only bullets", () => {
    const projects = projectsOf(linesOf("• Solar Dryer – built a low-cost fruit dryer for a farm co-op\n• Rain Gauge: logged rainfall with a microcontroller"), NOW);
    expect(projects.map((p) => p.name)).toEqual(["Solar Dryer", "Rain Gauge"]);
  });
});
