/**
 * The shape every reader (PDF, DOCX, plain text) turns a document into: its lines in reading order, each with the layout
 * facts the extractors use (text size, boldness, where it starts and ends, which column it sits in). Extractors never see
 * the file format, only these lines.
 */

/** One piece of a line, split off where a wide gap separates it from the text before it (a date pushed to the right edge). */
export interface LinePart {
  text: string;
  /** Where the piece starts and ends, in points from the page's left edge (0 for formats without positions). */
  left: number;
  right: number;
}

export interface Line {
  /** The line's text: its parts joined with " | ". */
  text: string;
  parts: LinePart[];
  /** The tallest text on the line, in points. */
  size: number;
  /** Whether most of the line's letters are bold. */
  bold: boolean;
  /** Where the line starts and ends, in points from the page's left edge. */
  left: number;
  right: number;
  /** Where the text of the line's column ends on its page (the right margin): a line reaching it may have been wrapped. */
  columnRight: number;
  /** The empty space between this line and the one above it in the same column, in multiples of this line's size (0 for the first). */
  gapAbove: number;
  /** 1-based page number (DOCX and plain text: always 1). */
  page: number;
  /** 0 for text across the whole page; on a page in two columns, 1 for the left column and 2 for the right one. */
  column: 0 | 1 | 2;
  /** A heading style the source format names outright (a DOCX "Heading 1" paragraph); null when the format says nothing. */
  styleHeading: boolean;
}

/** A document read into lines, with what the reader noticed on the way. */
export interface ReadDocument {
  lines: Line[];
  pages: number;
  /** Pages laid out in two columns. */
  twoColumnPages: number[];
  /** Web, e-mail and phone addresses the file links to, which may not be written out ("LinkedIn" linked to a profile). */
  links: string[];
  warnings: string[];
}

/** Word processors and symbol fonts write list bullets as private-use characters; they become "•" so one rule finds them. */
const PRIVATE_USE = /\p{Co}/gu;
/** Spaces of every width, and characters that take no room, which PDFs scatter through text. */
const ODD_SPACES = /\p{Zs}/gu;
/** Invisible formatting characters: zero-width spaces and joiners, soft hyphens, the byte-order mark. */
const NO_WIDTH = /\p{Cf}/gu;

/** What Windows code page 1252 shows for the bytes 0x80–0x9F, for undoing text that was decoded with it by mistake. */
const CODE_PAGE_HIGH = "€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ";
/**
 * A run of characters that UTF-8 text turns into when read as Latin-1 or code page 1252: a letter that starts a UTF-8
 * character (0xC2–0xF4) and the characters that follow it ("Ã©" for "é", "â€“" for "–", "ï¼" for a dash that lost a byte).
 */
const DAMAGED_RUN = /[\xc2-\xf4][\x80-\xbf€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]{1,3}/g;

/** The byte a character stood for, or null when it cannot have come from one byte. */
function byteOf(char: string): number | null {
  const fromCodePage = CODE_PAGE_HIGH.indexOf(char);
  if (fromCodePage >= 0) return 0x80 + fromCodePage;
  const code = char.charCodeAt(0);
  return code < 0x100 ? code : null;
}

/** How many bytes a UTF-8 character starting with this byte has. */
const lengthOfCharacterStartingWith = (lead: number) => (lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : 2);

/**
 * Some PDFs store UTF-8 text but declare a Windows code page, so a dash or bullet comes out as odd letters ("â€“", "â€¢",
 * "Â " for a no-break space) and break date ranges and lists. Each damaged run is turned back into the bytes it came from
 * and decoded as UTF-8. A run that lost its last bytes and stands alone between spaces ("09/2013 ï¼ Current") becomes a
 * dash, as that is what stands alone between words in a line of dates or a heading. Anything else that does not decode is
 * left as written, so real accented text ("Café–Bar") never changes.
 */
function repairMojibake(text: string): string {
  return text.replace(DAMAGED_RUN, (run: string, at: number) => {
    const bytes = [...run].map(byteOf);
    if (bytes.some((byte) => byte === null)) return run;
    const values = bytes as number[];
    if (values.length < lengthOfCharacterStartingWith(values[0]!)) {
      const standsAlone = !/\S/.test(text[at - 1] ?? " ") && !/\S/.test(text[at + run.length] ?? " ");
      return standsAlone ? "–" : run;
    }
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(values));
    } catch {
      return run;
    }
  });
}

/**
 * Text as the extractors expect it: mis-decoded UTF-8 repaired, ligatures and full-width letters made ordinary ("ﬁ" →
 * "fi"), every kind of space a plain space, invisible characters removed, symbol-font bullets turned into "•".
 */
export function normalizeText(text: string): string {
  return repairMojibake(text).normalize("NFKC").replace(NO_WIDTH, "").replace(ODD_SPACES, " ").replace(PRIVATE_USE, "•");
}

/** A line made from parts, with its text and edges worked out. Empty parts are dropped; null when nothing is left. */
export function lineFromParts(parts: LinePart[], layout: Omit<Line, "text" | "parts" | "left" | "right" | "columnRight">): Line | null {
  const kept = parts
    .map((part) => ({ ...part, text: part.text.replace(/\s+/g, " ").trim() }))
    .filter((part) => part.text !== "");
  if (!kept.length) return null;
  const right = Math.max(...kept.map((part) => part.right));
  return { text: kept.map((part) => part.text).join(" | "), parts: kept, left: kept[0]!.left, right, columnRight: right, ...layout };
}

/** Sets each line's `columnRight`: the furthest any line of the same page and column reaches. */
export function withColumnRight(lines: Line[]): Line[] {
  const furthest = new Map<string, number>();
  const keyOf = (line: Line) => `${line.page}|${line.column}`;
  for (const line of lines) furthest.set(keyOf(line), Math.max(furthest.get(keyOf(line)) ?? 0, line.right));
  for (const line of lines) line.columnRight = furthest.get(keyOf(line))!;
  return lines;
}
