// The demo page: reads a dropped résumé with the resuma-parser library inside the page and shows what was found.
// Nothing is sent anywhere (the page's security policy forbids any connection), and nothing is stored.
import { matchResume, parseJobDescription, parseResume, parseResumeText } from "./resuma-parser.js";

// Made-up examples for visitors without a résumé to hand (the same ones as the developer playground).
const SAMPLE_RESUME = `Morgan Ellis
morgan.ellis@example.com | +1 555 010 4477 | Springfield, IL

SUMMARY
Retail supervisor with five years in busy stores, leading teams and keeping stock and displays in order.

SKILLS
Operations: Inventory control, Staff scheduling, Cash handling
Tools: Microsoft Excel, Point of sale systems

EXPERIENCE
Assistant Store Manager   Mar 2022 - Present
Northside Outfitters, Springfield, IL
- Lead a team of 12 sales associates and plan their weekly shifts
- Run weekly inventory counts and cut stock losses by a fifth
Sales Supervisor   Jun 2019 - Feb 2022
Corner Market
- Trained new staff on cash handling and opening routines

EDUCATION
Associate of Applied Science in Business Management, Lakeside College, 2019`;

const SAMPLE_JOB = `Store Operations Manager
We are hiring a store operations manager with 3+ years of experience running a retail store.
Skills: Inventory control, Staff scheduling, Visual merchandising, Cash handling, Microsoft Excel
Responsibilities
- Lead and schedule a team of sales associates across two shifts
- Keep stock levels right with weekly inventory counts
- Plan visual merchandising for seasonal campaigns
- Report weekly sales and margins to the area manager
Requirements
- Associate degree or higher in business or retail management`;

/** The largest file read, so a mistaken drop of a huge file does not freeze the page. */
const MAX_FILE_BYTES = 20 * 1024 * 1024;

const $ = (id) => document.getElementById(id);
let current = null;

/** Builds an element. Children are nodes or text; text is always inserted as text, never as HTML. */
function h(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === "class") element.className = value;
    else element.setAttribute(name, value === true ? "" : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === "") continue;
    element.append(child instanceof Node ? child : String(child));
  }
  return element;
}

/** A value that was read, marked with the highlighter. */
const read = (text) => (text ? h("mark", {}, text) : null);
const joinWith = (separator, items) => items.filter(Boolean).flatMap((item, index) => (index ? [separator, item] : [item]));

function setStatus(text, isError = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", isError);
}

// ---------- Reading ----------

async function readFile(file) {
  if (file.size > MAX_FILE_BYTES) {
    setStatus(`That file is ${Math.round(file.size / 1024 / 1024)} MB; résumés this page reads are under 20 MB.`, true);
    return;
  }
  setStatus(`Reading ${file.name}…`);
  try {
    show(await parseResume(file, { includeText: false }), file.name);
  } catch (error) {
    setStatus(`Could not read ${file.name}: ${error instanceof Error ? error.message : String(error)}`, true);
  }
}

function show(result, label) {
  current = result;
  const found = result.diagnostics.warnings.length && !result.name && !result.experience.length && !result.emails.length;
  setStatus(found ? `Little could be read from ${label}.` : `Read ${label} in ${result.diagnostics.elapsedMs} ms, inside this page.`, Boolean(found));
  $("sheet").replaceChildren(...sheetOf(result));
  $("checks").replaceChildren(...checksOf(result));
  $("json").textContent = JSON.stringify(result, null, 2);
  $("match").replaceChildren();
  $("hero").hidden = true;
  $("results").hidden = false;
  $("results").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

// ---------- The résumé, read back ----------

function dateRange(start, end, current) {
  if (!start) return null;
  return `${start.text} – ${current ? "Present" : end ? end.text : "?"}`;
}

function sheetOf(r) {
  const nodes = [];
  nodes.push(r.name ? h("p", { class: "person" }, read(r.name)) : h("p", { class: "empty" }, "No name was found."));
  if (r.headline) nodes.push(h("p", { class: "headline" }, read(r.headline)));
  const contact = [...r.emails, ...r.phones, r.location, ...r.links.map((link) => link.url ?? String(link))].filter(Boolean);
  if (contact.length) nodes.push(h("p", { class: "contact" }, contact.map((item) => h("span", {}, read(item)))));

  if (r.summary) nodes.push(h("h2", {}, "Summary"), h("p", { class: "summary" }, read(r.summary)));

  nodes.push(h("h2", {}, "Experience"));
  if (!r.experience.length) nodes.push(h("p", { class: "empty" }, "No jobs were found."));
  for (const job of r.experience) {
    nodes.push(
      h(
        "div",
        { class: "entry" },
        h("div", { class: "entry-head" }, joinWith(", ", [read(job.title) ?? h("span", { class: "empty" }, "no title"), read(job.company)])),
        h("div", { class: "entry-sub" }, joinWith(" · ", [read(dateRange(job.startDate, job.endDate, job.current)), read(job.location)])),
        job.description.length ? h("ul", { class: "points" }, job.description.slice(0, 4).map((point) => h("li", {}, point))) : null,
      ),
    );
  }
  if (r.totalExperienceYears !== null) nodes.push(h("p", { class: "entry-sub" }, "Total: ", read(`${r.totalExperienceYears} years`), " of work, overlapping jobs counted once"));

  nodes.push(h("h2", {}, "Education"));
  if (!r.education.length) nodes.push(h("p", { class: "empty" }, "No education was found."));
  for (const school of r.education) {
    nodes.push(
      h(
        "div",
        { class: "entry" },
        h("div", { class: "entry-head" }, joinWith(", ", [read(school.degree), read(school.field)])),
        h("div", { class: "entry-sub" }, joinWith(" · ", [read(school.institution), read(dateRange(school.startDate, school.endDate, false) ?? school.endDate?.text), read(school.grade)])),
      ),
    );
  }

  nodes.push(h("h2", {}, "Skills"));
  if (!r.skills.length) nodes.push(h("p", { class: "empty" }, "No skills were found."));
  const groups = new Map();
  for (const skill of r.skills) groups.set(skill.group ?? "", [...(groups.get(skill.group ?? "") ?? []), skill.name]);
  for (const [group, names] of groups) {
    if (group) nodes.push(h("p", { class: "group" }, group));
    nodes.push(h("div", { class: "skills" }, names.map((name) => read(name))));
  }

  const extras = [
    ["Projects", r.projects.map((project) => project.name)],
    ["Certifications", r.certifications.map((item) => joinWith(", ", [item.name, item.issuer]).join(""))],
    ["Languages", r.languages.map((item) => joinWith(", ", [item.name, item.level]).join(""))],
  ];
  for (const [title, items] of extras) {
    if (!items.length) continue;
    nodes.push(h("h2", {}, title), h("div", { class: "skills" }, items.map((item) => read(item))));
  }
  return nodes;
}

// ---------- What is worth checking ----------

function checksOf(r) {
  const items = [];
  const good = (text) => items.push(h("li", { class: "good" }, text));
  const warn = (text) => items.push(h("li", { class: "warn" }, text));

  for (const warning of r.diagnostics.warnings) warn(warning);
  r.name ? good("Your name was found.") : warn("No name was found at the top. Put it alone on the first line.");
  r.emails.length ? good("An e-mail address was found.") : warn("No e-mail address was found.");
  r.phones.length ? good("A phone number was found.") : warn("No phone number was found.");
  if (r.experience.length) {
    good(`${r.experience.length} ${r.experience.length === 1 ? "job was" : "jobs were"} found.`);
    const noDates = r.experience.filter((job) => !job.startDate).length;
    const noCompany = r.experience.filter((job) => !job.company).length;
    if (noDates) warn(`${noDates} ${noDates === 1 ? "job has" : "jobs have"} no readable dates. Write them like "Mar 2021 – Present".`);
    if (noCompany) warn(`${noCompany} ${noCompany === 1 ? "job has" : "jobs have"} no employer that could be told apart from the title. "Title, Company" or a separate line helps.`);
  } else warn('No jobs were found. A heading such as "Experience" or "Work history" helps a computer find them.');
  if (!r.education.length) warn('No education was found. A heading such as "Education" helps.');
  if (!r.skills.length) warn('No skills were found. A "Skills" section with a list helps.');
  if (r.diagnostics.twoColumnPages.length) good("Two-column pages were read column by column.");
  items.push(h("li", { class: "note" }, "Other systems read résumés in their own ways; these notes are about what this reader found."));
  return items;
}

// ---------- Against a job ad ----------

function terms(label, words, kind) {
  if (!words.length) return null;
  return h("p", { class: "terms" }, h("span", { class: "label" }, label), " ", words.map((word) => h("span", { class: `tag ${kind}` }, word)));
}

function compare() {
  if (!current) return;
  const ad = $("job").value.trim();
  if (!ad) {
    $("match").replaceChildren(h("p", { class: "note" }, "Paste a job ad first."));
    return;
  }
  const result = matchResume(current, parseJobDescription(ad));
  if (result.score === null) {
    $("match").replaceChildren(h("p", { class: "note" }, result.reason === "no_resume_text" ? "The résumé has no readable text to compare." : "The ad gives no skills or points to compare."));
    return;
  }
  $("match").replaceChildren(
    h("div", { class: "score" }, h("span", { class: "score-number" }, String(Math.round(result.score))), h("span", { class: "score-label" }, "out of 100")),
    result.skills ? terms("Skills you show:", result.skills.matched, "hit") : null,
    result.skills ? terms("Skills to add if you have them:", result.skills.missing, "miss") : null,
    result.keywords ? terms("Points not covered:", result.keywords.missing.slice(0, 6), "miss") : null,
    result.experience ? h("p", { class: "terms" }, `You show ${result.experience.resumeYears ?? "no"} years of work; the ad asks for ${result.experience.requiredYears}.`) : null,
  );
}

// ---------- Wiring ----------

const dropzone = $("dropzone");
$("file").addEventListener("change", () => {
  const [file] = $("file").files;
  if (file) readFile(file);
  $("file").value = "";
});
for (const type of ["dragenter", "dragover"]) {
  dropzone.addEventListener(type, (event) => {
    event.preventDefault();
    dropzone.classList.add("over");
  });
}
for (const type of ["dragleave", "drop"]) dropzone.addEventListener(type, () => dropzone.classList.remove("over"));
dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  const [file] = event.dataTransfer?.files ?? [];
  if (file) readFile(file);
});
// A file dropped anywhere else would make the browser open it and leave the page.
for (const type of ["dragover", "drop"]) window.addEventListener(type, (event) => event.preventDefault());

$("sample").addEventListener("click", () => show(parseResumeText(SAMPLE_RESUME, { includeText: false }), "the made-up résumé"));
$("sample-job").addEventListener("click", () => {
  $("job").value = SAMPLE_JOB;
  compare();
});
$("score").addEventListener("click", compare);
$("again").addEventListener("click", () => {
  current = null;
  $("results").hidden = true;
  $("hero").hidden = false;
  setStatus("");
  $("dropzone").focus?.();
});
