import type { Line } from "../read/line.js";
import type { Project } from "../types.js";
import { linksIn } from "./contact.js";
import { withoutDates } from "./dates.js";
import { datedEntriesOf, descriptionItems } from "./experience.js";
import { isBullet, shorten, trimSeparators, withoutBullet, wordCount } from "./text.js";

/**
 * Reads the entries of a projects section. Projects are written like jobs (a name line, maybe dates, then bullets), so the
 * same grouping is used. A section made only of bullets takes each bullet's lead as the name ("Chat app – Built a…",
 * "Inventory tool: Wrote…").
 */

/** A project's name is at most this many words; a longer lead is a sentence. */
const NAME_MAX_WORDS = 14;
const MAX_NAME = 150;
/** Words that only point at the project's link ("GitHub", "Live demo") and are dropped from its name. */
const LINK_WORDS = /\s*\b(?:github|gitlab|link|demo|live(?: demo)?|code|repo|source)\s*$/i;

function projectName(text: string, now: Date): string {
  return shorten(trimSeparators(withoutDates(text, now).replace(/\([^)]*\d[^)]*\)/g, " ").replace(LINK_WORDS, "").replace(/\s+/g, " ")), MAX_NAME);
}

/** A bullet's lead: the words before a colon, or before a dash followed by a lower-case word or a verb's description. */
function leadOf(item: string): { name: string; rest: string } | null {
  const match = item.match(/^(.{2,120}?)(?:\s*[:：]\s+|\s+[–—-]\s+(?=\p{Lu}\p{Ll}+ed\b|\p{Ll}))(.+)$/u);
  if (!match || wordCount(match[1]!) > NAME_MAX_WORDS) return null;
  return { name: match[1]!, rest: match[2]! };
}

export function projectsOf(sectionLines: readonly Line[], now: Date): Project[] {
  if (!sectionLines.length) return [];
  const projects: Project[] = [];
  for (const entry of datedEntriesOf(sectionLines, now)) {
    const items = descriptionItems(entry.body);
    const entryText = [...entry.heading, ...entry.body].map((line) => line.text).join("\n");
    const links = linksIn(entryText);
    const headedByBullet = entry.heading.length === 1 && isBullet(entry.heading[0]!.text);
    if (entry.heading.length && !headedByBullet) {
      projects.push({
        name: projectName(entry.heading[0]!.parts[0]?.text ?? entry.heading[0]!.text, now),
        description: [...entry.heading.slice(1).map((line) => projectName(line.text, now)).filter(Boolean), ...items],
        startDate: entry.dates?.start ?? null,
        endDate: entry.dates?.end ?? null,
        links,
      });
      continue;
    }
    // Only bullets: each bullet with a lead ("Solar Dryer – built…", "Rain Gauge: logged…") is a project of its own.
    const bullets = headedByBullet ? [withoutBullet(entry.heading[0]!.text), ...items] : items;
    for (const item of bullets) {
      const lead = leadOf(item);
      if (lead) projects.push({ name: projectName(lead.name, now), description: [lead.rest], startDate: null, endDate: null, links: linksIn(item) });
      else if (projects.length) projects.at(-1)!.description.push(item);
      else projects.push({ name: projectName(item.split(/[.:]/)[0] ?? item, now), description: [item], startDate: null, endDate: null, links: linksIn(item) });
    }
  }
  return projects.filter((project) => project.name);
}
