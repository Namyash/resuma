import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseResume, parseResumeText } from "../src/index.js";
import { makeDocx, tableRow } from "./helpers/docx.js";
import { NOW } from "./helpers/lines.js";
import { column, makePdf, PAGE_WIDTH } from "./helpers/pdf.js";

const folder = mkdtempSync(path.join(tmpdir(), "resuma-parser-test-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** A one-column résumé of a fictional chef: large name, bold capital headings, dates against the right margin. */
async function chefPdf(): Promise<Uint8Array> {
  return makePdf([
    [
      { text: "Morgan Ellis", x: 50, top: 50, size: 20, bold: true },
      ...column(["Head Chef", "Portland, OR | morgan.ellis@example.com | +1 503 555 0142 | linkedin.com/in/morgan-ellis-example"], { top: 72 }),
      ...column(
        [
          { text: "SUMMARY", bold: true, size: 12 },
          "Chef with ten years in restaurant kitchens, menu design and team training.",
          { text: "EXPERIENCE", bold: true, size: 12 },
          { text: "Head Chef | Harbour Bistro | Portland, OR", bold: true },
          { text: "- Lead a kitchen team of 12 across two services a day", indent: 8 },
          { text: "Sous Chef | Corner Kitchen", bold: true },
          { text: "- Built the seasonal menu with local farms", indent: 8 },
          { text: "EDUCATION", bold: true, size: 12 },
          "Associate of Applied Science in Culinary Arts",
          "Lakeside Community College",
          { text: "SKILLS", bold: true, size: 12 },
          "Kitchen: Menu costing, Food safety, Butchery",
          "Languages: English, Spanish",
          { text: "LANGUAGES", bold: true, size: 12 },
          "English (Native), Spanish (Fluent)",
        ],
        { top: 110, gap: 16 },
      ),
      // Dates pushed against the right margin, on the job lines.
      { text: "Mar 2019 - Present", x: PAGE_WIDTH - 50, top: 110 + 3 * 16, alignRight: true },
      { text: "2015 - 2019", x: PAGE_WIDTH - 50, top: 110 + 5 * 16, alignRight: true },
      { text: "2013", x: PAGE_WIDTH - 50, top: 110 + 8 * 16, alignRight: true },
    ],
  ]);
}

describe("parseResume on a PDF", () => {
  it("reads every field of a one-column résumé", async () => {
    const result = await parseResume(await chefPdf(), { now: NOW });
    expect(result.name).toBe("Morgan Ellis");
    expect(result.headline).toBe("Head Chef");
    expect(result.emails).toEqual(["morgan.ellis@example.com"]);
    expect(result.phones).toEqual(["+1 503 555 0142"]);
    expect(result.links).toEqual([{ url: "linkedin.com/in/morgan-ellis-example", kind: "linkedin" }]);
    expect(result.location).toBe("Portland, OR");
    expect(result.summary).toMatch(/^Chef with ten years/);
    expect(result.experience.map((job) => [job.title, job.company, job.location, job.startDate?.text, job.current, job.description.length])).toEqual([
      ["Head Chef", "Harbour Bistro", "Portland, OR", "Mar 2019", true, 1],
      ["Sous Chef", "Corner Kitchen", null, "2015", false, 1],
    ]);
    expect(result.totalExperienceYears).toBe(11.5);
    expect(result.education).toEqual([
      expect.objectContaining({ degree: "Associate of Applied Science", level: "associate", field: "Culinary Arts", institution: "Lakeside Community College", endDate: { text: "2013", year: 2013, month: null } }),
    ]);
    expect(result.skills).toContainEqual({ name: "Food safety", group: "Kitchen" });
    expect(result.skills).toContainEqual({ name: "Spanish", group: "Languages" });
    expect(result.languages).toEqual([
      { name: "English", level: "Native" },
      { name: "Spanish", level: "Fluent" },
    ]);
    expect(result.sections.map((s) => s.kind)).toEqual(["summary", "experience", "education", "skills", "languages"]);
    expect(result.diagnostics).toMatchObject({ format: "pdf", pages: 1, twoColumnPages: [], warnings: [] });
    expect(result.diagnostics.confidence.overall).toBeGreaterThan(0.8);
  });

  it("reads a two-column page column by column", async () => {
    const left = column([{ text: "CONTACT", bold: true }, "riley@example.com", "555 010 2030", { text: "SKILLS", bold: true }, "Payroll", "Bookkeeping", "Excel"], { x: 40, top: 120 });
    const right = column(
      [{ text: "EXPERIENCE", bold: true }, { text: "Accounts Clerk", bold: true }, "Northwind Traders | 2020 - 2023", "- Reconciled supplier accounts each month", "- Prepared VAT returns for review"],
      { x: 250, top: 120 },
    );
    const pdf = await makePdf([[{ text: "Riley Quinn", x: 40, top: 60, size: 22, bold: true }, ...left, ...right]]);
    const result = await parseResume(pdf, { now: NOW });
    expect(result.diagnostics.twoColumnPages).toEqual([1]);
    expect(result.name).toBe("Riley Quinn");
    expect(result.emails).toEqual(["riley@example.com"]);
    expect(result.skills.map((s) => s.name)).toEqual(["Payroll", "Bookkeeping", "Excel"]);
    expect(result.experience).toEqual([expect.objectContaining({ title: "Accounts Clerk", company: "Northwind Traders", description: ["Reconciled supplier accounts each month", "Prepared VAT returns for review"] })]);
  });

  it("reads a file path, and warns instead of failing for a scanned (text-less) PDF", async () => {
    const file = path.join(folder, "blank.pdf");
    writeFileSync(file, await makePdf([[]]));
    const result = await parseResume(file);
    expect(result.diagnostics.format).toBe("pdf");
    expect(result.diagnostics.warnings.join(" ")).toMatch(/no readable text/);
  });
});

describe("parseResume on other inputs", () => {
  it("reads a Word document with styles, tabbed dates, a table row and a header", async () => {
    const docx = makeDocx(
      [
        { text: "Plumber", size: 12 },
        { text: "Experience", style: "Heading1" },
        { text: ["Lead Plumber, Flowright Ltd", "Feb 2021 – Present"], bold: true },
        { text: "Installed heating systems in new homes", listItem: true },
        tableRow(["Apprentice Plumber, Pipeworks Co", "2017 – 2021"]),
        { text: "Education", style: "Heading1" },
        { text: "Level 3 Diploma in Plumbing, Southside College, 2019" },
      ],
      { header: ["Casey Morgan", "casey@example.com"], links: ["https://www.linkedin.com/in/casey-example"] },
    );
    const result = await parseResume(docx, { now: NOW });
    expect(result.diagnostics.format).toBe("docx");
    expect(result.name).toBe("Casey Morgan");
    expect(result.emails).toEqual(["casey@example.com"]);
    expect(result.links.map((l) => l.kind)).toEqual(["linkedin"]);
    expect(result.experience.map((job) => [job.title, job.company, job.startDate?.year, job.current])).toEqual([
      ["Lead Plumber", "Flowright Ltd", 2021, true],
      ["Apprentice Plumber", "Pipeworks Co", 2017, false],
    ]);
    expect(result.experience[0]!.description).toEqual(["Installed heating systems in new homes"]);
    expect(result.education[0]).toMatchObject({ degree: "Level 3 Diploma", field: "Plumbing", institution: "Southside College", level: "diploma" });
  });

  it("reads plain text", () => {
    const result = parseResumeText("Alex Kim\nalex@example.com\n\nSKILLS\nCustomer service, Cash handling\n\nEXPERIENCE\nCashier   2022 - 2024\n- Handled 300 sales a day", { now: NOW });
    expect(result).toMatchObject({ name: "Alex Kim", emails: ["alex@example.com"], totalExperienceYears: 3 });
    expect(result.skills.map((s) => s.name)).toEqual(["Customer service", "Cash handling"]);
  });

  it.each([
    ["a missing file", path.join(folder, "missing.pdf"), /Could not read the input/],
    ["random bytes", new Uint8Array([0, 159, 146, 150, 1, 2, 3]), /Unknown file type/],
    ["an old .doc file", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), /\.doc files are not supported/],
    ["a damaged PDF", new TextEncoder().encode("%PDF-1.7 this is not really a pdf"), /Could not read the PDF/],
    ["a ZIP that is not a Word file", makeZipWithoutDocument(), /Could not read the DOCX/],
  ])("never throws for %s", async (_, input, warning) => {
    const result = await parseResume(input as string | Uint8Array, { now: NOW });
    expect(result.diagnostics.warnings.join(" ")).toMatch(warning);
    expect(result.experience).toEqual([]);
  });

  it("does not change the caller's bytes", async () => {
    const pdf = await chefPdf();
    const copy = pdf.slice();
    await parseResume(pdf, { now: NOW });
    expect(pdf).toEqual(copy);
  });
});

function makeZipWithoutDocument(): Uint8Array {
  // A DOCX built with no paragraphs still has word/document.xml, so take its bytes and rename that entry.
  const bytes = Buffer.from(makeDocx([]));
  return new Uint8Array(Buffer.from(bytes.toString("latin1").replaceAll("word/document.xml", "word/elsewhere.xml"), "latin1"));
}

describe("parseResume on PDF layouts", () => {
  it("keeps a large name apart from a small tagline set just under it", async () => {
    const pdf = await makePdf([
      [
        { text: "Jordan", x: 200, top: 60, size: 30 },
        { text: "Avery", x: 330, top: 60, size: 30, bold: true },
        { text: "Payroll Specialist", x: 240, top: 67, size: 8 },
        ...column(
          [
            "jordan.avery@example.com",
            "Payroll specialist with eight years of running monthly payroll for teams of every size and shape",
            { text: "EXPERIENCE", bold: true },
            ["Payroll Clerk", "Jan 2020 - Present"],
            "Contoso Ltd",
            "- Ran the monthly payroll for four hundred staff across three sites and two separate countries",
            "- Matched every timesheet to its contract before the payroll was closed and sent to the bank",
          ],
          { top: 90 },
        ),
      ],
    ]);
    const result = await parseResume(pdf, { now: NOW });
    expect(result.name).toBe("Jordan Avery");
    expect(result.headline).toBe("Payroll Specialist");
  });

  it("leaves out a footer repeated on every page", async () => {
    const footer = (page: number) => ({ text: `Updated March 2026 - Jordan Avery - Resume - ${page}`, x: 220, top: 760, size: 8 });
    const pdf = await makePdf([
      [...column([{ text: "Jordan Avery", size: 20 }, "jordan.avery@example.com", { text: "EXPERIENCE", bold: true }, "Contoso Ltd", ["Payroll Clerk", "Jan 2020 - Present"], "- Ran the monthly payroll"]), footer(1)],
      [...column(["Northwind Traders Inc.", ["Accounts Assistant", "Mar 2017 - Dec 2019"], "- Matched invoices to orders"]), footer(2)],
    ]);
    const result = await parseResume(pdf, { now: NOW });
    expect(result.experience.map((job) => [job.title, job.company])).toEqual([
      ["Payroll Clerk", "Contoso Ltd"],
      ["Accounts Assistant", "Northwind Traders Inc."],
    ]);
    expect(JSON.stringify(result.experience)).not.toContain("Resume - ");
  });
});
