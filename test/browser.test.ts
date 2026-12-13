import { describe, expect, it } from "vitest";
import { parseResume as parseInBrowser } from "../src/browser.js";
import { parseResume as parseInNode } from "../src/index.js";
import { readZipTexts, ZipError } from "../src/read/zip.js";
import { makeDocx, makeZip } from "./helpers/docx.js";
import { NOW } from "./helpers/lines.js";
import { column, makePdf } from "./helpers/pdf.js";

/** The parts of a result that do not depend on timing. */
const comparable = (result: Awaited<ReturnType<typeof parseInNode>>) => ({ ...result, diagnostics: { ...result.diagnostics, elapsedMs: 0 } });

async function samplePdf(): Promise<Uint8Array> {
  return makePdf([
    [
      { text: "Riley Quinn", x: 50, top: 50, size: 20, bold: true },
      ...column(
        [
          "riley.quinn@example.com | +1 555 010 2030",
          { text: "EXPERIENCE", bold: true, size: 12 },
          ["Payroll Clerk", "Jan 2020 - Present"],
          "Contoso Ltd",
          { text: "- Ran the monthly payroll for four hundred staff", indent: 8 },
          { text: "EDUCATION", bold: true, size: 12 },
          "BSc Accounting, Northwind University",
        ],
        { top: 80 },
      ),
    ],
  ]);
}

describe("unzipping", () => {
  it("reads entries compressed the way Word saves them", async () => {
    const archive = makeZip({ "word/document.xml": "<doc>résumé text</doc>".repeat(40) }, true);
    const texts = await readZipTexts(archive, ["word/document.xml"], 1_000_000);
    expect(texts.get("word/document.xml")).toBe("<doc>résumé text</doc>".repeat(40));
  });

  it("stops a compressed entry that unpacks past the size limit", async () => {
    const archive = makeZip({ "word/document.xml": "a".repeat(200_000) }, true);
    await expect(readZipTexts(archive, ["word/document.xml"], 50_000)).rejects.toBeInstanceOf(ZipError);
  });
});

describe("parseResume for browsers", () => {
  it("reads a dropped PDF file exactly as the Node entry reads its bytes", async () => {
    const pdf = await samplePdf();
    const dropped = new Blob([pdf], { type: "application/pdf" });
    const inBrowser = await parseInBrowser(dropped, { now: NOW });
    const inNode = await parseInNode(pdf, { now: NOW });
    expect(inBrowser.name).toBe("Riley Quinn");
    expect(inBrowser.experience[0]).toMatchObject({ title: "Payroll Clerk", company: "Contoso Ltd" });
    expect(comparable(inBrowser)).toEqual(comparable(inNode));
  });

  it("reads a compressed Word file the same way in both entries", async () => {
    const docx = makeDocx([{ text: "Experience", style: "Heading1" }, { text: ["Bookkeeper, Fabrikam Ltd", "Mar 2019 – Present"], bold: true }], {
      header: ["Avery Stone", "avery@example.com"],
      compressed: true,
    });
    const inBrowser = await parseInBrowser(docx.buffer.slice(docx.byteOffset, docx.byteOffset + docx.byteLength) as ArrayBuffer, { now: NOW });
    const inNode = await parseInNode(docx, { now: NOW });
    expect(inBrowser.experience[0]).toMatchObject({ title: "Bookkeeper", company: "Fabrikam Ltd" });
    expect(comparable(inBrowser)).toEqual(comparable(inNode));
  });

  it("never rejects on something that is not a file", async () => {
    const result = await parseInBrowser("cv.pdf" as unknown as Blob);
    expect(result.diagnostics.warnings.join(" ")).toMatch(/Could not read the input/);
  });
});
