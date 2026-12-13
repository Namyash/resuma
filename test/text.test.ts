import { describe, expect, it } from "vitest";
import { isBullet, joinWrapped, splitOutsideBrackets, trimSeparators, withoutBullet, wordCount } from "../src/extract/text.js";
import { normalizeText } from "../src/read/line.js";

describe("text helpers", () => {
  it("joins a word broken at a line's end, and keeps a real hyphen", () => {
    expect(joinWrapped(["Handled commun-", "ication with clients"])).toBe("Handled communication with clients");
    expect(joinWrapped(["Led a cross-", "Functional team"])).toBe("Led a cross-Functional team");
  });

  it("splits a list but not inside brackets", () => {
    expect(splitOutsideBrackets("Python (pandas, NumPy), Go, SQL", ",").map((s) => s.trim())).toEqual(["Python (pandas, NumPy)", "Go", "SQL"]);
  });

  it("does not count separators as words", () => {
    expect(wordCount("Store Manager | Acme Retail | Springfield, IL")).toBe(6);
  });

  it("trims separators but keeps a full stop after a word", () => {
    expect(trimSeparators("| Acme Inc. –")).toBe("Acme Inc.");
    expect(trimSeparators("Acme University .")).toBe("Acme University");
  });

  it("knows list bullets", () => {
    expect(isBullet("• Served 200 guests a night")).toBe(true);
    expect(isBullet("- Served guests")).toBe(true);
    expect(isBullet("-2019")).toBe(false);
    expect(withoutBullet("➢  Trained staff")).toBe("Trained staff");
  });
});

/** Characters written by code point, so the test text shows what it holds. */
const SYMBOL_FONT_BULLET = String.fromCodePoint(0xf0b7);
const NO_BREAK_SPACE = String.fromCodePoint(0xa0);
const FI_LIGATURE = String.fromCodePoint(0xfb01);

describe("normalizeText", () => {
  it("turns symbol-font bullets, ligatures and odd spaces into plain text", () => {
    expect(normalizeText(`${SYMBOL_FONT_BULLET} of${FI_LIGATURE}ce${NO_BREAK_SPACE}work`)).toBe("• office work");
  });

  it("repairs UTF-8 that was read as Latin-1, and leaves real accents alone", () => {
    expect(normalizeText("CafÃ© manager")).toBe("Café manager");
    expect(normalizeText("Café manager")).toBe("Café manager");
    // A no-break space read as Latin-1 ("Â" + no-break space) becomes a plain space.
    expect(normalizeText(`objectives.Â${NO_BREAK_SPACE}end`)).toBe("objectives. end");
  });

  // Dashes, bullets and quotes damaged the same way.
  it.each([
    ["09/2013 â€“ Current", "09/2013 – Current"],
    ["Jan 2020 â€” Dec 2021", "Jan 2020 — Dec 2021"],
    ["â€¢ Led the team", "• Led the team"],
  ])("puts %s back as %s", (damaged, expected) => {
    expect(normalizeText(damaged)).toBe(expected);
  });

  it("turns a dash that lost its last byte into a dash, only where it stands alone", () => {
    expect(normalizeText("09/2013 ï¼ Current")).toBe("09/2013 – Current");
    expect(normalizeText("Company Name ï¼ City")).toBe("Company Name – City");
    expect(normalizeText("Café–Bar")).toBe("Café–Bar");
  });

  it("leaves ordinary text, accents and symbols alone", () => {
    for (const text of ["Café owner, naïve design — 2019 – 2021", "Résumé • Zoë", "100% © share"]) expect(normalizeText(text)).toBe(text);
  });
});
