import type { Line } from "../read/line.js";
import type { Language } from "../types.js";
import { listItems } from "./lists.js";
import { splitOutsideBrackets, trimSeparators, wordCount } from "./text.js";

/** Reads a languages list into each language and the level written next to it. */

/** A language name: one to three words starting with a capital ("English", "Brazilian Portuguese"). */
const LANGUAGE_NAME = /^\p{Lu}[\p{L}'’-]*(?:\s+\p{Lu}?[\p{L}'’-]+){0,2}$/u;

/** "English (Native)", "French – B2", "Hindi: Fluent", "German, conversational": the name and the level written next to it. */
export function languagesOf(sectionLines: readonly Line[]): Language[] {
  if (!sectionLines.length) return [];
  const languages: Language[] = [];
  for (const item of listItems(sectionLines)) {
    // Several languages on one line are separated by commas, bullets or bars, except inside brackets.
    for (const piece of splitOutsideBrackets(item, ",;|•·")) {
      const text = piece.trim();
      if (!text) continue;
      const match = text.match(/^(.+?)\s*(?:\(([^)]+)\)|[:：–—-]\s*(.+))?$/u);
      const name = trimSeparators(match?.[1] ?? text);
      const level = (match?.[2] ?? match?.[3] ?? "").trim() || null;
      if (LANGUAGE_NAME.test(name)) languages.push({ name, level });
      // A level written alone after a comma ("English, fluent") belongs to the language before it.
      else if (languages.length && !languages.at(-1)!.level && /^\p{Ll}/u.test(text) && wordCount(text) <= 4) languages.at(-1)!.level = text;
    }
  }
  return languages;
}
