import { describe, expect, it } from "vitest";
import { contactOf, emailsIn, linkKindOf, linksIn, phonesIn } from "../src/extract/contact.js";
import { linesOf, NOW } from "./helpers/lines.js";

describe("contact pieces", () => {
  it("finds e-mail addresses", () => {
    expect(emailsIn("Mail: jordan.avery+cv@example.co.uk | other")).toEqual(["jordan.avery+cv@example.co.uk"]);
  });

  it("finds phone numbers and leaves date ranges alone", () => {
    expect(phonesIn("+1 (555) 010-2030 • 2019 - 2021 • 01.2019 – 03.2020", NOW)).toEqual(["+1 (555) 010-2030"]);
  });

  it("finds web links that are not e-mail domains", () => {
    expect(linksIn("jo@example.com | linkedin.com/in/jo-example | https://jo.example.dev")).toEqual(["linkedin.com/in/jo-example", "https://jo.example.dev"]);
  });

  it("names the kind of site a link is on", () => {
    expect(linkKindOf("https://www.linkedin.com/in/someone")).toBe("linkedin");
    expect(linkKindOf("github.com/someone")).toBe("github");
    expect(linkKindOf("https://someone.example.dev")).toBe("website");
  });
});

describe("contactOf", () => {
  const top = linesOf(`
JORDAN AVERY
Registered Nurse
Springfield, IL | jordan@example.com | (555) 010-2030`);

  it("reads the name, headline, location and contact details from the top", () => {
    const contact = contactOf(top, [], top, [], new Set(), NOW);
    expect(contact).toMatchObject({
      name: "Jordan Avery",
      headline: "Registered Nurse",
      location: "Springfield, IL",
      emails: ["jordan@example.com"],
      phones: ["(555) 010-2030"],
    });
  });

  it("does not take a job title at the top for the name", () => {
    const lines = linesOf("STORE MANAGER\nSummary text here.");
    expect(contactOf(lines, [], lines, [], new Set(["store manager"]), NOW).name).toBeNull();
  });

  it("adds a link the file only points to, but not a longer form of one already written", () => {
    const fileLinks = ["https://www.linkedin.com/in/jordan-avery-12ab?trk=x", "https://github.com/jordan-example/project"];
    const lines = linesOf("Jordan Avery\nlinkedin.com/in/jordan-avery | github.com/jordan-example");
    const links = contactOf(lines, [], lines, fileLinks, new Set(), NOW).links.map((link) => link.url);
    expect(links).toEqual(["linkedin.com/in/jordan-avery", "github.com/jordan-example", "https://github.com/jordan-example/project"]);
  });
});
