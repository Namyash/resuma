// resuma-parser playground page. Plain JavaScript with no build step, so a contributor can read and change it directly.
// Résumé text is only ever inserted as text (never as HTML), so a crafted résumé cannot run anything in this page.

const PARTS = [
  { key: "skills", label: "Skills" },
  { key: "keywords", label: "Requirements" },
  { key: "experience", label: "Experience" },
  { key: "education", label: "Education" },
];
const POLL_MS = 1500;
const RERUN_AFTER_TYPING_MS = 700;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const STORAGE_KEY = "resuma-parser-playground";
const CHANGES_SHOWN = 60;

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

// ---------- State ----------

const state = {
  files: [], // { name, size, data (base64) }
  current: null, // { job, results, at }
  previousRun: null,
  baseline: null,
  changes: new Map(), // file name -> [{ path, before, after }]
  selected: null,
  tab: "read",
  serverStartedAt: null,
  running: false,
  error: null,
};

const $ = (id) => document.getElementById(id);

/** Builds an element. Children are nodes or text; text is always inserted as text. */
function h(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === "class") element.className = value;
    // Styles are set through the element's style object: the page's security policy refuses style attributes.
    else if (name === "style") Object.assign(element.style, value);
    else if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else element.setAttribute(name, value === true ? "" : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === "") continue;
    element.append(child instanceof Node ? child : String(child));
  }
  return element;
}

// ---------- Saving the job description and weights between visits (résumés are never saved) ----------

function saveInputs() {
  const weights = Object.fromEntries(PARTS.map((part) => [part.key, $(`weight-${part.key}`).value]));
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ job: $("job").value, weights }));
}

function restoreInputs() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!saved) return;
    $("job").value = saved.job ?? "";
    for (const part of PARTS) if (saved.weights?.[part.key] !== undefined) $(`weight-${part.key}`).value = saved.weights[part.key];
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
}

// ---------- Files ----------

function base64OfBytes(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function addFiles(fileList) {
  const rejected = [];
  for (const file of fileList) {
    if (file.size > MAX_FILE_BYTES) {
      rejected.push(`${file.name} is larger than 10 MB`);
      continue;
    }
    const data = base64OfBytes(new Uint8Array(await file.arrayBuffer()));
    state.files = state.files.filter((existing) => existing.name !== file.name).concat({ name: file.name, size: file.size, data });
  }
  state.error = rejected.length ? `Not added: ${rejected.join("; ")}.` : null;
  renderFileList();
  await run();
}

function removeFile(name) {
  state.files = state.files.filter((file) => file.name !== name);
  if (state.selected === name) state.selected = null;
  renderFileList();
  if (state.files.length) run();
  else {
    state.current = null;
    render();
  }
}

function sizeText(bytes) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function renderFileList() {
  $("file-list").replaceChildren(
    ...state.files.map((file) =>
      h(
        "li",
        {},
        h("span", {}, file.name),
        h("span", { class: "size" }, sizeText(file.size)),
        h("button", { type: "button", class: "remove", "aria-label": `Remove ${file.name}`, onclick: () => removeFile(file.name) }, "×"),
      ),
    ),
  );
}

// ---------- Running the library ----------

function weights() {
  const values = {};
  for (const part of PARTS) {
    const value = Number($(`weight-${part.key}`).value);
    values[part.key] = Number.isFinite(value) && value >= 0 ? value : 0;
  }
  return values;
}

async function run() {
  if (!state.files.length) return render();
  if (state.running) {
    state.runAgain = true;
    return;
  }
  state.running = true;
  $("run").disabled = true;
  $("run").textContent = "Reading…";
  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job: $("job").value, weights: weights(), files: state.files.map(({ name, data }) => ({ name, data })) }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? `The server answered ${response.status}.`);
    const reference = state.baseline ?? state.current;
    state.previousRun = state.current;
    state.current = { job: data.job, results: data.results, at: new Date() };
    state.changes = changesBetween(reference, state.current);
    state.error = null;
    if (!state.current.results.some((result) => result.name === state.selected)) state.selected = ranked()[0]?.name ?? null;
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
  } finally {
    state.running = false;
    $("run").disabled = false;
    $("run").textContent = "Read and score";
    render();
    if (state.runAgain) {
      state.runAgain = false;
      run();
    }
  }
}

let typingTimer = null;
function runAfterTyping() {
  saveInputs();
  clearTimeout(typingTimer);
  typingTimer = setTimeout(run, RERUN_AFTER_TYPING_MS);
}

// ---------- What changed since the reference run ----------

/** Paths left out of the comparison: they change on every run or hold the whole text again. */
const NOT_COMPARED = /^resume\.(text|diagnostics\.elapsedMs)$|^resume\.sections\[\d+\]\.lines/;

/** Every leaf value of an object, by its path ("resume.experience[0].title"). */
function flatten(value, path, into = new Map()) {
  if (Array.isArray(value)) {
    if (!value.length) into.set(path, "(none)");
    value.forEach((item, index) => flatten(item, `${path}[${index}]`, into));
  } else if (value && typeof value === "object") {
    const keys = Object.keys(value);
    if (!keys.length) into.set(path, "(none)");
    for (const key of keys) flatten(value[key], `${path}.${key}`, into);
  } else if (!NOT_COMPARED.test(path)) into.set(path, value);
  return into;
}

function changesBetween(reference, current) {
  const changes = new Map();
  if (!reference) return changes;
  for (const result of current.results) {
    const before = reference.results.find((old) => old.name === result.name);
    if (!before) continue;
    const oldValues = new Map([...flatten(before.resume, "resume"), ...flatten(before.match, "match")]);
    const newValues = new Map([...flatten(result.resume, "resume"), ...flatten(result.match, "match")]);
    const list = [];
    for (const path of new Set([...oldValues.keys(), ...newValues.keys()])) {
      const [was, now] = [oldValues.get(path), newValues.get(path)];
      if (JSON.stringify(was) !== JSON.stringify(now)) list.push({ path, before: was, after: now });
    }
    changes.set(result.name, list);
  }
  return changes;
}

/** Whether the value at a path, or anything inside it, changed in the selected résumé. */
function changedAt(path) {
  const list = state.changes.get(state.selected) ?? [];
  return list.some((change) => change.path === path || change.path.startsWith(`${path}.`) || change.path.startsWith(`${path}[`));
}

/** A value, marked when it changed since the reference run. */
function value(path, text) {
  return h("span", { class: changedAt(path) ? "changed" : false }, text);
}

const shown = (item) => (item === undefined ? "(not there)" : item === null ? "(empty)" : typeof item === "string" ? `“${item}”` : String(item));

// ---------- Rendering ----------

function ranked() {
  return [...(state.current?.results ?? [])].sort((a, b) => (b.match?.score ?? -1) - (a.match?.score ?? -1));
}

function selectedResult() {
  return state.current?.results.find((result) => result.name === state.selected) ?? null;
}

function render() {
  const hasResults = Boolean(state.current?.results.length);
  $("empty").hidden = hasResults || Boolean(state.error);
  $("detail").hidden = !hasResults;
  renderRanking();
  if (state.error) $("ranking").before(errorBox());
  else document.querySelector(".results > .error")?.remove();
  if (hasResults) renderDetail();
}

function errorBox() {
  document.querySelector(".results > .error")?.remove();
  return h("p", { class: "error", role: "alert" }, state.error);
}

function renderRanking() {
  const reference = state.baseline ?? state.previousRun;
  $("ranking").replaceChildren(
    ...ranked().map((result) => {
      const before = reference?.results.find((old) => old.name === result.name)?.match?.score;
      const score = result.match?.score;
      const delta = typeof before === "number" && typeof score === "number" && before !== score ? score - before : null;
      const changeCount = state.changes.get(result.name)?.length ?? 0;
      return h(
        "li",
        {},
        h(
          "button",
          { type: "button", "aria-current": result.name === state.selected ? "true" : "false", onclick: () => select(result.name) },
          h("span", { class: "rank-score" }, score ?? "–"),
          h("span", { class: "rank-name" }, result.name),
          h(
            "span",
            { class: "rank-note" },
            delta !== null ? h("mark", {}, `${delta > 0 ? "+" : ""}${delta} since compared run`) : changeCount ? h("mark", {}, `${changeCount} changed`) : result.resume.name ?? "No name found",
          ),
        ),
      );
    }),
  );
}

function select(name) {
  state.selected = name;
  render();
}

function renderDetail() {
  const result = selectedResult();
  if (!result) return;
  $("detail-title").textContent = result.name;
  $("score").replaceChildren(scoreView(result.match));
  $("changes").replaceChildren(changesView(state.changes.get(result.name)));
  for (const tab of document.querySelectorAll("[role=tab]")) {
    const selected = tab.dataset.tab === state.tab;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected) $("panel").setAttribute("aria-labelledby", tab.id);
  }
  const views = { read: readView, match: matchView, sections: sectionsView, diagnostics: diagnosticsView, json: jsonView };
  $("panel").replaceChildren(views[state.tab](result));
}

function scoreView(match) {
  if (!match) return h("p", { class: "no-score" }, "Add a job description to score this résumé.");
  if (match.score === null) return h("p", { class: "no-score" }, match.reason === "no_resume_text" ? "No text could be read from this résumé, so it has no score." : "The job description gives nothing to compare yet: add skills or requirement lines.");
  const parts = PARTS.filter((part) => match.weights[part.key] > 0).map((part) => {
    const partScore = match[part.key]?.score ?? 0;
    return { ...part, partScore, weight: match.weights[part.key], earned: partScore * match.weights[part.key] };
  });
  return h(
    "div",
    {},
    h(
      "div",
      { class: "score-line" },
      h("span", { class: `score-value${changedAt("match.score") ? " changed" : ""}` }, match.score),
      h(
        "div",
        { class: "score-bar", role: "img", "aria-label": `Score ${match.score} of 100` },
        parts.map((part) => h("span", { class: `part-${part.key}`, style: { width: `${part.earned}%` }, title: `${part.label}: ${part.earned.toFixed(1)}` })),
      ),
    ),
    h(
      "ul",
      { class: "score-parts" },
      parts.map((part) =>
        h(
          "li",
          {},
          h("span", { class: `swatch part-${part.key}`, "aria-hidden": "true" }),
          `${part.label} ${part.partScore.toFixed(2)} × ${part.weight} = `,
          value(`match.${part.key}.score`, part.earned.toFixed(1)),
        ),
      ),
    ),
  );
}

function changesView(list) {
  const against = state.baseline ? "the pinned baseline" : "the previous run";
  if (!list) return h("p", { class: "no-changes" }, state.baseline ? "Not in the pinned baseline." : "First run: nothing to compare yet.");
  if (!list.length) return h("p", { class: "no-changes" }, `Nothing changed since ${against}.`);
  return h(
    "details",
    { open: list.length <= 8 },
    h("summary", {}, `${list.length} ${list.length === 1 ? "value" : "values"} changed since ${against}`),
    h(
      "ul",
      {},
      list.slice(0, CHANGES_SHOWN).map((change) =>
        h("li", {}, h("span", { class: "change-path" }, change.path), " ", h("span", { class: "change-before" }, shown(change.before)), " → ", h("mark", {}, shown(change.after))),
      ),
      list.length > CHANGES_SHOWN ? h("li", {}, `…and ${list.length - CHANGES_SHOWN} more (see the JSON view).`) : null,
    ),
  );
}

const dateText = (date) => (date ? date.text || `${date.month ? `${date.month}/` : ""}${date.year}` : null);

function readView(result) {
  const resume = result.resume;
  const missing = (text) => h("span", { class: "missing-value" }, text);
  const section = (title, items) => (items.length ? [h("h3", {}, title), ...items] : []);

  const contact = [
    ...resume.emails.map((email, i) => value(`resume.emails[${i}]`, email)),
    ...resume.phones.map((phone, i) => value(`resume.phones[${i}]`, phone)),
    ...resume.links.map((link, i) => value(`resume.links[${i}]`, `${link.url} (${link.kind})`)),
    resume.location ? value("resume.location", resume.location) : null,
  ].filter(Boolean);

  const jobs = resume.experience.map((job, i) => {
    const path = `resume.experience[${i}]`;
    const dates = [dateText(job.startDate), job.current ? "Present" : dateText(job.endDate)].filter(Boolean).join(" – ");
    return h(
      "div",
      { class: "entry" },
      h(
        "div",
        { class: "entry-head" },
        h("span", {}, h("span", { class: "entry-title" }, value(`${path}.title`, job.title ?? "(no title)")), job.company ? [" — ", value(`${path}.company`, job.company)] : null, job.location ? [", ", value(`${path}.location`, job.location)] : null),
        h("span", { class: "entry-dates" }, value(`${path}.startDate`, dates || "no dates"), job.durationMonths ? ` (${job.durationMonths} months)` : null),
      ),
      job.description.length ? h("ul", {}, job.description.map((line, j) => h("li", {}, value(`${path}.description[${j}]`, line)))) : null,
    );
  });

  const schooling = resume.education.map((entry, i) => {
    const path = `resume.education[${i}]`;
    return h(
      "div",
      { class: "entry" },
      h(
        "div",
        { class: "entry-head" },
        h("span", {}, h("span", { class: "entry-title" }, value(`${path}.degree`, entry.degree ?? "(no degree)")), entry.field ? [" in ", value(`${path}.field`, entry.field)] : null),
        h("span", { class: "entry-dates" }, value(`${path}.endDate`, [dateText(entry.startDate), dateText(entry.endDate)].filter(Boolean).join(" – ") || "no dates")),
      ),
      h("div", {}, value(`${path}.institution`, entry.institution ?? "(no school)"), entry.location ? [", ", value(`${path}.location`, entry.location)] : null, entry.grade ? [", grade ", value(`${path}.grade`, entry.grade)] : null, entry.level ? h("span", { class: "missing-value" }, `  level: ${entry.level}`) : null),
    );
  });

  const groups = new Map();
  resume.skills.forEach((skill, i) => {
    const group = skill.group ?? "Other";
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(value(`resume.skills[${i}]`, skill.name));
  });
  const skillLines = [...groups].map(([group, names]) => h("p", { class: "skill-group" }, h("span", { class: "group-name" }, `${group}: `), names.flatMap((name, i) => (i ? [", ", name] : [name]))));

  return h(
    "div",
    { class: "sheet" },
    h("p", { class: "person" }, resume.name ? value("resume.name", resume.name) : missing("No name found")),
    resume.headline ? h("p", { class: "headline" }, value("resume.headline", resume.headline)) : null,
    h("p", { class: "contact" }, contact.length ? contact : missing("No contact details found")),
    section("Summary", resume.summary ? [h("p", {}, value("resume.summary", resume.summary))] : []),
    section("Experience", jobs.length ? [...jobs, h("p", { class: "missing-value" }, "Total experience: ", value("resume.totalExperienceYears", resume.totalExperienceYears === null ? "no dated jobs" : `${resume.totalExperienceYears} years`))] : [missing("No jobs found")]),
    section("Education", schooling.length ? schooling : [missing("No education found")]),
    section("Skills", skillLines.length ? skillLines : [missing("No skills found")]),
    section("Projects", resume.projects.map((project, i) => h("div", { class: "entry" }, h("span", { class: "entry-title" }, value(`resume.projects[${i}].name`, project.name)), project.description.length ? h("ul", {}, project.description.map((line) => h("li", {}, line))) : null))),
    section("Certifications", resume.certifications.map((item, i) => h("p", { class: "entry" }, value(`resume.certifications[${i}]`, [item.name, item.issuer, dateText(item.date)].filter(Boolean).join(" — "))))),
    section("Languages", resume.languages.length ? [h("p", {}, resume.languages.map((language, i) => value(`resume.languages[${i}]`, language.level ? `${language.name} (${language.level})` : language.name)).flatMap((node, i) => (i ? [", ", node] : [node])))] : []),
  );
}

function matchView(result) {
  const match = result.match;
  const job = state.current?.job;
  if (!match || !job) return h("p", { class: "no-score" }, "Write or paste a job description on the left to see how this résumé matches it.");
  const partHeading = (label, key) => h("h3", {}, `${label} `, match[key] ? h("span", { class: "part-score" }, value(`match.${key}.score`, `${Math.round(match[key].score * 100)}% met`)) : null);
  const chips = (items, kind) => items.map((item) => h("li", { class: `chip ${kind}` }, item));
  return h(
    "div",
    { class: "match-grid" },
    h(
      "section",
      {},
      partHeading("Skills", "skills"),
      match.skills ? h("ul", { class: "chips" }, chips(match.skills.matched, "has"), chips(match.skills.missing, "lacks")) : h("p", { class: "no-score" }, "The job lists no skills (add a line like “Skills: Python, SQL”)."),
    ),
    h(
      "section",
      {},
      partHeading("Requirements", "keywords"),
      match.keywords
        ? h("ul", { class: "points" }, match.keywords.matched.map((point) => h("li", { class: "met" }, point)), match.keywords.missing.map((point) => h("li", { class: "unmet" }, point)))
        : h("p", { class: "no-score" }, "The job has no requirement lines."),
    ),
    h(
      "section",
      {},
      partHeading("Experience", "experience"),
      match.experience
        ? h("p", {}, `The job asks for ${match.experience.requiredYears} years; the résumé's dated jobs cover `, value("match.experience.resumeYears", match.experience.resumeYears === null ? "no years (no dated jobs)" : `${match.experience.resumeYears} years`), ".")
        : h("p", { class: "no-score" }, "The job asks for no number of years."),
    ),
    match.education
      ? h("section", {}, partHeading("Education", "education"), h("p", {}, `The job asks for ${match.education.requiredLevel}; the résumé's highest level is ${match.education.resumeLevel ?? "not found"}.`))
      : null,
    h(
      "section",
      {},
      h("h3", {}, "The job as read"),
      h(
        "dl",
        { class: "facts" },
        h("dt", {}, "Title"),
        h("dd", {}, job.title ?? "(none: the first line is too long to be a title)"),
        h("dt", {}, "Skills"),
        h("dd", {}, job.skills?.length ? job.skills.join(", ") : "(none)"),
        h("dt", {}, "Requirement lines"),
        h("dd", {}, String(job.requirements?.length ?? 0)),
        h("dt", {}, "Years asked"),
        h("dd", {}, job.minYears ?? "(none)"),
        h("dt", {}, "Education asked"),
        h("dd", {}, job.minEducation ?? "(none)"),
      ),
    ),
  );
}

function sectionsView(result) {
  const sections = result.resume.sections;
  if (!sections.length) return h("p", { class: "no-score" }, "No section headings were found: everything was read as one block.");
  return h(
    "div",
    { class: "section-list" },
    sections.map((section) => h("section", {}, h("h3", {}, section.heading, " ", h("span", { class: "kind" }, `read as ${section.kind}, page ${section.page}`)), h("pre", {}, section.lines.join("\n")))),
  );
}

function diagnosticsView(result) {
  const d = result.resume.diagnostics;
  const meter = (share) => h("span", { class: "meter", "aria-hidden": "true" }, h("span", { style: { width: `${Math.round(share * 100)}%` } }));
  return h(
    "div",
    {},
    h(
      "dl",
      { class: "facts" },
      h("dt", {}, "File type"),
      h("dd", {}, d.format ?? "not recognised"),
      h("dt", {}, "Pages"),
      h("dd", {}, String(d.pages)),
      h("dt", {}, "Two-column pages"),
      h("dd", {}, d.twoColumnPages.length ? d.twoColumnPages.join(", ") : "none"),
      h("dt", {}, "Lines read"),
      h("dd", {}, String(d.lineCount)),
      h("dt", {}, "Body text size"),
      h("dd", {}, d.bodyTextSize ? `${d.bodyTextSize} pt` : "not known"),
      h("dt", {}, "Time"),
      h("dd", {}, `${d.elapsedMs} ms`),
      ...Object.entries(d.confidence).flatMap(([field, share]) => [h("dt", {}, `Confidence: ${field}`), h("dd", {}, meter(share), value(`resume.diagnostics.confidence.${field}`, share.toFixed(2)))]),
    ),
    h("h3", {}, "Warnings"),
    d.warnings.length ? h("ul", { class: "warnings" }, d.warnings.map((warning) => h("li", {}, warning))) : h("p", { class: "no-score" }, "None."),
  );
}

function jsonView(result) {
  const text = JSON.stringify({ resume: result.resume, match: result.match }, null, 2);
  const copy = h("button", { type: "button", class: "secondary" }, "Copy JSON");
  copy.addEventListener("click", async () => {
    await navigator.clipboard.writeText(text);
    copy.textContent = "Copied";
    setTimeout(() => (copy.textContent = "Copy JSON"), 1500);
  });
  return h("div", {}, h("div", { class: "json-tools" }, copy), h("pre", { class: "json" }, text));
}

// ---------- Following the server: a restart means the library's code changed ----------

async function pollStatus() {
  try {
    const response = await fetch("/api/status", { cache: "no-store" });
    const status = await response.json();
    const restarted = state.serverStartedAt !== null && status.startedAt !== state.serverStartedAt;
    state.serverStartedAt = status.startedAt;
    const git = status.git
      ? `${status.git.commit ? `commit ${status.git.commit}` : "no commits yet"}, ${status.git.changedFiles} source ${status.git.changedFiles === 1 ? "file" : "files"} changed`
      : "not a git checkout";
    const loaded = new Date(status.startedAt).toLocaleTimeString();
    $("status").dataset.state = "online";
    $("status").textContent = `Library ${status.version} from this folder (${git}). Code loaded at ${loaded}; watching for changes.`;
    if (restarted && state.files.length) {
      $("status").textContent = `The library's code changed at ${loaded}: running the résumés again.`;
      await run();
    }
  } catch {
    $("status").dataset.state = "offline";
    $("status").textContent = "The playground server is restarting or stopped. Run npm run playground if it does not come back.";
  } finally {
    setTimeout(pollStatus, POLL_MS);
  }
}

// ---------- Wiring ----------

function textFile(name, text) {
  const bytes = new TextEncoder().encode(text);
  return { name, size: bytes.length, data: base64OfBytes(bytes) };
}

function setUp() {
  restoreInputs();
  $("job").addEventListener("input", runAfterTyping);
  for (const part of PARTS) $(`weight-${part.key}`).addEventListener("input", runAfterTyping);
  $("sample-job").addEventListener("click", () => {
    $("job").value = SAMPLE_JOB;
    runAfterTyping();
  });
  $("sample-resume").addEventListener("click", () => {
    state.files = state.files.filter((file) => file.name !== "sample-resume.txt").concat(textFile("sample-resume.txt", SAMPLE_RESUME));
    renderFileList();
    run();
  });
  $("files").addEventListener("change", (event) => {
    addFiles([...event.target.files]);
    event.target.value = "";
  });
  const drop = $("drop");
  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    drop.dataset.over = "";
  });
  drop.addEventListener("dragleave", () => delete drop.dataset.over);
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    delete drop.dataset.over;
    addFiles([...event.dataTransfer.files]);
  });
  $("run").addEventListener("click", run);
  $("pin").addEventListener("click", () => {
    state.baseline = state.baseline ? null : state.current;
    $("pin").setAttribute("aria-pressed", String(Boolean(state.baseline)));
    $("pin").textContent = state.baseline ? "Unpin baseline" : "Pin as baseline";
    $("compare-note").textContent = state.baseline ? "Changes are compared with the pinned baseline." : "Changes are compared with the previous run.";
    if (state.current) state.changes = changesBetween(state.baseline ?? state.previousRun, state.current);
    render();
  });
  const tabs = [...document.querySelectorAll("[role=tab]")];
  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      state.tab = tab.dataset.tab;
      renderDetail();
    });
    tab.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
      state.tab = next.dataset.tab;
      renderDetail();
      next.focus();
    });
  }
  render();
  pollStatus();
}

setUp();
