import { describe, expect, it } from "vitest";
import { experienceOf, titleCompanyPlace } from "../src/extract/experience.js";
import { linesOf, NOW, withBold } from "./helpers/lines.js";

const brief = (text: string) => experienceOf(linesOf(text), NOW).map((job) => [job.title, job.company, job.startDate?.text ?? null, job.current, job.description.length]);

describe("experienceOf", () => {
  it("reads a heading above its dated line", () => {
    expect(
      brief(`
Head Chef
Harbour Bistro | Jan 2020 – Present
• Ran a team of eight
• Wrote the seasonal menu
Sous Chef
Corner Kitchen | 2016 – 2019
• Prepared sauces`),
    ).toEqual([
      ["Head Chef", "Harbour Bistro", "Jan 2020", true, 2],
      ["Sous Chef", "Corner Kitchen", "2016", false, 1],
    ]);
  });

  it("reads a heading below a line of dates alone", () => {
    expect(
      brief(`
04/2013 to 06/2016
Electrician, Brightline Services
• Wired new homes
06/2016 to Current
Lead Electrician, Volt Works
• Led site crews`),
    ).toEqual([
      ["Electrician", "Brightline Services", "04/2013", false, 1],
      ["Lead Electrician", "Volt Works", "06/2016", true, 1],
    ]);
  });

  it("reads dates pushed to the right edge and keeps the description apart", () => {
    const [job] = experienceOf(linesOf("Registered Nurse   Mar 2018 - Feb 2022\nCity Hospital, Springfield, IL\n- Cared for 20 patients a shift\n  across two wards."), NOW);
    expect(job).toMatchObject({ title: "Registered Nurse", company: "City Hospital", location: "Springfield, IL", durationMonths: 48 });
    expect(job!.description).toEqual(["Cared for 20 patients a shift across two wards."]);
  });

  it("finds a job written without dates among dated ones", () => {
    const lines = withBold(
      linesOf(`
Warehouse Assistant – Northline Logistics (3 months)
• Picked and packed orders
Forklift Operator – Northline Logistics   May 2023 – Jan 2024
• Moved stock safely`),
      [0, 2],
    );
    expect(experienceOf(lines, NOW).map((job) => [job.title, job.company, job.startDate?.text ?? null])).toEqual([
      ["Warehouse Assistant", "Northline Logistics", null],
      ["Forklift Operator", "Northline Logistics", "May 2023"],
    ]);
  });

  it("reads a section written only as bullets", () => {
    expect(brief("• Summer Intern at Riverside Clinic (6 weeks):\n    Shadowed the front desk.\n• Club Treasurer at Chess Club.")).toEqual([
      ["Summer Intern", "Riverside Clinic", null, false, 1],
      ["Club Treasurer", "Chess Club", null, false, 0],
    ]);
  });

  it("reads a job with one date as a start without an end or a length", () => {
    const [job] = experienceOf(linesOf("Supervisor   01/2014\n- Scheduled shifts"), NOW);
    expect(job).toMatchObject({ title: "Supervisor", startDate: { year: 2014, month: 1 }, endDate: null, current: false, durationMonths: null });
  });

  it("splits student blocks without any dates", () => {
    expect(brief("Library Assistant\nCampus Library\n- Shelved books\nTutor\n- Taught algebra")).toEqual([
      ["Library Assistant", "Campus Library", null, false, 1],
      ["Tutor", null, null, false, 1],
    ]);
  });

  it("does not start a job at a sentence that mentions a period", () => {
    expect(brief("Bookkeeper   2018 - 2020\nGrew the client list from 2018 to 2020 by working with local shops and cafés.")).toHaveLength(1);
  });
});

describe("titleCompanyPlace", () => {
  it("keeps a company that ends in a legal form whole, full stop included", () => {
    expect(titleCompanyPlace(linesOf("Northwind Co., Ltd.   Springfield, IL\nData Analyst   Jan 2020 – Present"), NOW)).toMatchObject({ title: "Data Analyst", company: "Northwind Co., Ltd." });
    expect(titleCompanyPlace(linesOf("Contoso Corp.   Portland, OR\nClerk   Jan 2019 – Dec 2019"), NOW)).toMatchObject({ company: "Contoso Corp." });
  });

  it("drops icon characters in front of the dates and the place, and reads a short name ending in '!'", () => {
    expect(titleCompanyPlace(linesOf("Head Chef\nTrattoria Uno!\nz Jan 2020 – Present   * Milan, Italy"), NOW)).toEqual({ title: "Head Chef", company: "Trattoria Uno!", location: "Milan, Italy" });
  });

  it("reads 'Title at Company'", () => {
    expect(titleCompanyPlace(linesOf("Barista at Bean There Cafe"), NOW)).toEqual({ title: "Barista", company: "Bean There Cafe", location: null });
  });

  it("puts the organisation second when its name ends like one", () => {
    expect(titleCompanyPlace(linesOf("Acme Corp | Project Manager"), NOW)).toMatchObject({ title: "Project Manager", company: "Acme Corp" });
  });

  it("takes the piece written next to the place as the company", () => {
    expect(titleCompanyPlace(linesOf("Greenfield Farms, Ames, IA\nFarm Hand"), NOW)).toMatchObject({ title: "Farm Hand", company: "Greenfield Farms", location: "Ames, IA" });
  });
});

describe("experienceOf, reading the whole section", () => {
  const brief = (text: string) => experienceOf(linesOf(text), NOW).map((job) => [job.title, job.company, job.startDate?.text ?? null]);

  it("reads outer bullets as markers in front of each job when finer bullets hold the details", () => {
    const section = [
      "• Northwind Traders   Springfield, IL",
      "    Data Analyst   Jan 2020 – Present",
      "        ◦ Built weekly sales reports for the regional team",
      "• Contoso Ltd   Portland, OR",
      "    Junior Analyst   Mar 2017 – Dec 2019",
      "        ◦ Cleaned and joined shipment data from three systems",
    ].join("\n");
    expect(brief(section)).toEqual([
      ["Data Analyst", "Northwind Traders", "Jan 2020"],
      ["Junior Analyst", "Contoso Ltd", "Mar 2017"],
    ]);
  });

  it("takes the pieces that share words from job to job as the titles, whichever comes first", () => {
    const companyFirst = "FABRIKAM | SOFTWARE ENGINEER   Jan 2021 – Present\nCONTOSO | SOFTWARE ENGINEERING INTERN   May 2019 – Aug 2019\nNORTHWIND | ENGINEERING INTERN   May 2018 – Aug 2018";
    expect(brief(companyFirst).map(([title, company]) => [title, company])).toEqual([
      ["SOFTWARE ENGINEER", "FABRIKAM"],
      ["SOFTWARE ENGINEERING INTERN", "CONTOSO"],
      ["ENGINEERING INTERN", "NORTHWIND"],
    ]);
    const titleFirst = "Software Engineer | Fabrikam   Jan 2021 – Present\nEngineering Intern | Contoso   May 2019 – Aug 2019";
    expect(brief(titleFirst).map(([title, company]) => [title, company])).toEqual([
      ["Software Engineer", "Fabrikam"],
      ["Engineering Intern", "Contoso"],
    ]);
  });

  it("leaves the order alone when titles repeat while employers share a word", () => {
    const section = "Co-Founder & CTO | Nexus Labs   Jun 2023 – Present\nResearch Intern | Fabrikam Research   May 2022 – Aug 2022\nResearch Intern | Contoso Research   May 2021 – Aug 2021";
    expect(brief(section).map(([title, company]) => [title, company])).toEqual([
      ["Co-Founder & CTO", "Nexus Labs"],
      ["Research Intern", "Fabrikam Research"],
      ["Research Intern", "Contoso Research"],
    ]);
  });

  it("splits 'Title (Company)' when the section writes jobs that way with different names in the brackets", () => {
    const section = "Line Cook (Osteria Verde)   Jan 2020 – Present\n- Worked the grill\nKitchen Porter (Hotel Lago)   Mar 2017 – Dec 2019\n- Kept the kitchen clean";
    expect(brief(section)).toEqual([
      ["Line Cook", "Osteria Verde", "Jan 2020"],
      ["Kitchen Porter", "Hotel Lago", "Mar 2017"],
    ]);
    // One bracketed word on its own is a note about the job, not its employer.
    expect(brief("Software Engineer (Contract)   Jan 2020 – Present\n- Built the API")[0]![1]).toBeNull();
  });

  it("starts a job at a piece of dates listed with 'and', from its first date", () => {
    expect(brief("Research Intern   Summer 2012 and 2013\n- Ran the lab's surveys")).toEqual([["Research Intern", null, "Summer 2012"]]);
  });
});
