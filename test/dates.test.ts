import { describe, expect, it } from "vitest";
import { dateRangesIn, datesIn, isOnlyDates, monthsBetween, readDate, withoutDates, yearsCovered } from "../src/extract/dates.js";
import { NOW } from "./helpers/lines.js";

describe("readDate", () => {
  it.each([
    ["Jan 2020", 2020, 1],
    ["January, 2020", 2020, 1],
    ["Sept. 2019", 2019, 9],
    ["03/2018", 2018, 3],
    ["3.2018", 2018, 3],
    ["2021-07", 2021, 7],
    ["2016", 2016, null],
    ["Summer 2019", 2019, null],
    ["Mar '19", 2019, 3],
  ])("reads %s", (written, year, month) => {
    expect(readDate(written, NOW)).toMatchObject({ year, month });
  });

  it("refuses years that cannot be a résumé date", () => {
    expect(readDate("1820", NOW)).toBeNull();
    expect(readDate("2090", NOW)).toBeNull();
  });
});

describe("dateRangesIn", () => {
  it("pairs two dates with months that stand side by side, as a PDF reads when its dash is drawn as a shape", () => {
    const [range] = dateRangesIn("Data Analyst   Sep. 2023 Mar. 2024", NOW);
    expect(range).toMatchObject({ start: { year: 2023, month: 9 }, end: { year: 2024, month: 3 }, current: false });
    expect(dateRangesIn("Mar. 2021 Present", NOW)[0]).toMatchObject({ start: { year: 2021, month: 3 }, current: true });
  });

  it("does not pair bare years, or dates side by side that run backwards", () => {
    expect(dateRangesIn("Awards 2019 2021", NOW)).toEqual([]);
    expect(dateRangesIn("Mar 2024 Sep 2023", NOW)).toEqual([]);
  });

  it("reads a range that runs to today", () => {
    const [range] = dateRangesIn("Store Manager  Jan 2020 – Present", NOW);
    expect(range).toMatchObject({ start: { year: 2020, month: 1 }, end: null, current: true });
  });

  it.each([
    ["03/2018 to 05/2019", 2018, 2019],
    ["2019-21", 2019, 2021],
    ["Summer 2019 - Fall 2020", 2019, 2020],
    ["May 2015 through June 2016", 2015, 2016],
  ])("reads %s", (text, startYear, endYear) => {
    expect(dateRangesIn(text, NOW)[0]).toMatchObject({ start: { year: startYear }, end: { year: endYear }, current: false });
  });

  it("reads an open start ('since 2021') as still going", () => {
    expect(dateRangesIn("Volunteer since 2021", NOW)[0]).toMatchObject({ start: { year: 2021 }, current: true });
  });

  it("skips ranges that run backwards or span more than a working life", () => {
    expect(dateRangesIn("2020 - 2015", NOW)).toEqual([]);
    expect(dateRangesIn("1950 - 2025", NOW)).toEqual([]);
  });

  it("does not read a phone number as dates", () => {
    expect(dateRangesIn("Call 2025550123", NOW)).toEqual([]);
  });
});

describe("other date helpers", () => {
  it("counts a list of dates joined by 'and' as dates alone", () => {
    expect(isOnlyDates("Summer 2012 and 2013")).toBe(true);
    expect(isOnlyDates("Sales and 2013")).toBe(false);
  });

  it("tells a line of dates alone", () => {
    expect(isOnlyDates("June 2013 – Current")).toBe(true);
    expect(isOnlyDates("to")).toBe(false);
    expect(isOnlyDates("Head Chef June 2013")).toBe(false);
  });

  it("takes ranges out of a text together with the brackets around them", () => {
    expect(withoutDates("Nurse, City Hospital (2019 – 2021)", NOW).replace(/\s+/g, " ").trim()).toBe("Nurse, City Hospital |");
  });

  it("finds single dates", () => {
    expect(datesIn("Graduated May 2020, honours 2021", NOW).map((d) => d.year)).toEqual([2020, 2021]);
  });

  it("counts months with both ends included, and to this month when current", () => {
    expect(monthsBetween({ text: "", year: 2020, month: 1 }, { text: "", year: 2020, month: 12 }, NOW)).toBe(12);
    expect(monthsBetween({ text: "", year: 2026, month: 1 }, null, NOW)).toBe(6);
  });

  it("counts overlapping periods once", () => {
    const years = yearsCovered(
      [
        { start: { text: "", year: 2018, month: 1 }, end: { text: "", year: 2019, month: 12 } },
        { start: { text: "", year: 2019, month: 1 }, end: { text: "", year: 2020, month: 12 } },
        { start: { text: "", year: 2022, month: 1 }, end: { text: "", year: 2022, month: 6 } },
      ],
      NOW,
    );
    expect(years).toBe(3.5);
    expect(yearsCovered([], NOW)).toBeNull();
  });
});
