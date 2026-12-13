import type { Line } from "../read/line.js";
import type { Skill } from "../types.js";
import { continuesLine } from "./lists.js";
import { comparable, joinWrapped, LABEL, splitOutsideBrackets, withoutBullet, wordCount } from "./text.js";

/**
 * Reads the skills of the skills sections. Skills are written as lists: "Group: a, b, c", bullets, one per line, or
 * several across a line. A group label ("Languages:", or a bold line over its list) is kept apart from the skill names.
 */

/** A skill is a few words; anything longer is a sentence about skills and is left out. */
const SKILL_MAX_WORDS = 6;
const SKILL_MAX_CHARS = 60;
/** A group label is at most this many words. */
const GROUP_MAX_WORDS = 6;
/** The characters that separate skills on a line. */
const SKILL_SEPARATORS = ",;|•·▪●◦";

/** The skills of one list entry, its group label (when it has one) dropped from the names and kept as the group. */
function skillsOfEntry(entry: string, group: string | null): Skill[] {
  let currentGroup = group;
  return splitOutsideBrackets(entry, SKILL_SEPARATORS).flatMap((piece) => {
    let text = piece;
    const colon = piece.match(LABEL);
    if (colon && wordCount(colon[1]!) <= GROUP_MAX_WORDS && piece.slice(colon[0].length).trim()) {
      const rest = piece.slice(colon[0].length);
      // "KiCad: for circuit drawings" explains a tool, so the skill is before the colon; "Tools: Git" starts a group.
      if (/^\s*\p{Ll}/u.test(rest) && wordCount(rest) >= 3) text = colon[1]!;
      else {
        currentGroup = colon[1]!.trim();
        text = rest;
      }
    }
    let name = text
      .replace(/^\s*(?:and|&)\s+/i, "")
      .replace(/[\s.]+$/, "")
      .trim();
    // A long remark in brackets is dropped ("Python (automation, data processing)" → "Python"); a short one stays ("(UVM)").
    const remark = name.match(/\s*\(([^)]*)\)\s*$/);
    if (remark && wordCount(remark[1]!) > 3) name = name.slice(0, remark.index).trim();
    name = withoutBullet(name);
    if (!name || !/\p{L}/u.test(name) || name.length > SKILL_MAX_CHARS || wordCount(name) > SKILL_MAX_WORDS) return [];
    return [{ name, group: currentGroup }];
  });
}

/**
 * Whether a line is a group label over the lines below it: it ends with ":" and nothing follows, or it is bold, short and
 * has no separators while the next line is not bold.
 */
function isGroupLine(line: Line, next: Line | undefined): boolean {
  const text = withoutBullet(line.text);
  if (/[:：]\s*$/u.test(text) && wordCount(text) <= GROUP_MAX_WORDS) return true;
  return line.bold && Boolean(next) && !next!.bold && wordCount(text) <= GROUP_MAX_WORDS && !/[,;|•]/.test(text);
}

/** The skills listed in the given sections, each once (the first spelling kept). */
export function skillsOf(sections: readonly { lines: Line[] }[]): Skill[] {
  const skills: Skill[] = [];
  for (const section of sections) {
    const lines = section.lines;
    let group: string | null = null;
    let entry: string[] = [];
    const finishEntry = () => {
      if (entry.length) skills.push(...skillsOfEntry(joinWrapped(entry), group));
      entry = [];
    };
    for (const [index, line] of lines.entries()) {
      if (isGroupLine(line, lines[index + 1])) {
        finishEntry();
        group = withoutBullet(line.text).replace(/[\s:：]+$/u, "");
        continue;
      }
      // Pieces spread across a line (a table of skills) are separate skills.
      const text = line.parts.map((part) => part.text).join(", ");
      const above = lines[index - 1];
      if (!above || !continuesLine(above, line)) finishEntry();
      entry.push(withoutBullet(text));
    }
    finishEntry();
  }
  const seen = new Set<string>();
  return skills.filter((skill) => {
    const key = comparable(skill.name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
