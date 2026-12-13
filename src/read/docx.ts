import { lineFromParts, normalizeText, type Line, type ReadDocument } from "./line.js";
import { readZipTexts, zipFileNames } from "./zip.js";

/**
 * Reads a Word document (.docx) as lines: one per paragraph, with its size, boldness, indent and heading style taken from
 * the document's own formatting. Tab stops split a paragraph into parts (dates are often tabbed to the right edge), and a
 * table row of single-paragraph cells becomes one line with a part per cell. Headers are read first (some résumés keep
 * the name and contact details there). Text in Word's "fallback" copies of drawings is skipped so it is not read twice.
 */

/** A DOCX file's parts are small; anything bigger than this is not a résumé (or is a crafted archive). */
const MAX_PART_BYTES = 20 * 1024 * 1024;
/** Word's own default when a document names no size: 11 pt. */
const DEFAULT_SIZE = 11;
/** Sizes in DOCX are in half-points, indents and spacing in twentieths of a point. */
const HALF_POINTS = 2;
const TWIPS = 20;
/** An estimate of a letter's width as a share of the text size, for the line's right edge (DOCX has no positions). */
const LETTER_WIDTH_SHARE = 0.5;

const DOCUMENT = "word/document.xml";
const STYLES = "word/styles.xml";
const RELATIONS = "word/_rels/document.xml.rels";

interface XmlTag {
  name: string;
  attributes: Map<string, string>;
  closing: boolean;
  selfClosing: boolean;
}

const decodeEntities = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex: string, decimal: string, named: string) => {
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
    if (decimal) return String.fromCodePoint(Number(decimal));
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[named.toLowerCase() as "amp"];
  });

/** Walks an XML text, calling `onTag` for each tag and `onText` for the text between tags. Enough for Office XML. */
function walkXml(xml: string, onTag: (tag: XmlTag) => void, onText: (text: string) => void): void {
  const pattern = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+)/g;
  for (const match of xml.matchAll(pattern)) {
    const [, closing, name, attributeText, selfClosing, cdata, text] = match;
    if (text !== undefined) onText(decodeEntities(text));
    else if (cdata !== undefined) onText(cdata);
    else if (name) {
      const attributes = new Map<string, string>();
      for (const attribute of (attributeText ?? "").matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        attributes.set(attribute[1]!, decodeEntities(attribute[2] ?? attribute[3] ?? ""));
      }
      onTag({ name, attributes, closing: closing === "/", selfClosing: selfClosing === "/" });
    }
  }
}

/** Whether a "w:b"-style switch is on: present without a value, or with a value other than false/0/off. */
const switchedOn = (tag: XmlTag) => !/^(?:false|0|off|none)$/i.test(tag.attributes.get("w:val") ?? "true");

interface StyleLook {
  size: number | null;
  bold: boolean | null;
  heading: boolean;
  basedOn: string | null;
}

/** Each paragraph style's size, boldness and whether it is a heading style, with styles' "based on" chains followed. */
function stylesOf(xml: string | undefined): { styles: Map<string, StyleLook>; defaultSize: number } {
  const styles = new Map<string, StyleLook>();
  let defaultSize = DEFAULT_SIZE;
  if (!xml) return { styles, defaultSize };
  let current: (StyleLook & { id: string }) | null = null;
  let inDefaults = false;
  walkXml(
    xml,
    (tag) => {
      if (tag.name === "w:docDefaults") inDefaults = !tag.closing;
      else if (tag.name === "w:style" && !tag.closing) current = { id: tag.attributes.get("w:styleId") ?? "", size: null, bold: null, heading: false, basedOn: null };
      else if (tag.name === "w:style" && tag.closing && current) {
        styles.set(current.id, current);
        current = null;
      } else if (tag.name === "w:sz" && !tag.closing) {
        const size = Number(tag.attributes.get("w:val")) / HALF_POINTS;
        if (current && size > 0) current.size = size;
        else if (inDefaults && size > 0) defaultSize = size;
      } else if (tag.name === "w:b" && current) current.bold = switchedOn(tag);
      else if (tag.name === "w:basedOn" && current) current.basedOn = tag.attributes.get("w:val") ?? null;
      else if (tag.name === "w:name" && current) current.heading = /^heading\s*\d/i.test(tag.attributes.get("w:val") ?? "");
    },
    () => {},
  );
  // A style without its own size or boldness takes its parent's (a few levels at most; a loop is cut off).
  const resolve = (id: string, depth = 0): StyleLook | undefined => {
    const style = styles.get(id);
    if (!style || depth > 10 || !style.basedOn) return style;
    const parent = resolve(style.basedOn, depth + 1);
    return { ...style, size: style.size ?? parent?.size ?? null, bold: style.bold ?? parent?.bold ?? null, heading: style.heading || Boolean(parent?.heading) };
  };
  return { styles: new Map([...styles.keys()].map((id) => [id, resolve(id)!])), defaultSize };
}

interface Paragraph {
  segments: string[];
  size: number;
  boldLetters: number;
  letters: number;
  left: number;
  spaceBefore: number;
  heading: boolean;
  listItem: boolean;
  /** The table cell the paragraph sits in: "table#row#cell", or null outside tables. */
  cell: string | null;
}

/** The paragraphs of one Office XML part (the document or a header), in order. */
function paragraphsOf(xml: string, styles: Map<string, StyleLook>, defaultSize: number): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  const open: Paragraph[] = [];
  const tables: { id: number; row: number; cell: number }[] = [];
  let tableCount = 0;
  let skipDepth = 0;
  let run: { bold: boolean | null; size: number | null } | null = null;
  let inText = false;
  let paragraphStyle: StyleLook | undefined;

  walkXml(
    xml,
    (tag) => {
      // Word keeps a plain copy of each drawing's text in "mc:Fallback" for old readers: it is skipped.
      if (tag.name === "mc:Fallback" || tag.name === "w:del" || tag.name === "w:instrText") {
        if (!tag.selfClosing) skipDepth += tag.closing ? -1 : 1;
        return;
      }
      if (skipDepth > 0) return;
      const paragraph = open.at(-1);
      switch (tag.name) {
        case "w:tbl":
          if (tag.closing) tables.pop();
          else tables.push({ id: ++tableCount, row: 0, cell: 0 });
          break;
        case "w:tr":
          if (!tag.closing && tables.at(-1)) Object.assign(tables.at(-1)!, { row: tables.at(-1)!.row + 1, cell: 0 });
          break;
        case "w:tc":
          if (!tag.closing && tables.at(-1)) tables.at(-1)!.cell++;
          break;
        case "w:p":
          if (tag.closing || tag.selfClosing) {
            const done = open.pop();
            if (done) paragraphs.push(done);
          } else {
            const table = tables.at(-1);
            open.push({ segments: [""], size: 0, boldLetters: 0, letters: 0, left: 0, spaceBefore: 0, heading: false, listItem: false, cell: table ? `${table.id}#${table.row}#${table.cell}` : null });
            paragraphStyle = undefined;
          }
          break;
        case "w:pStyle":
          if (paragraph) {
            paragraphStyle = styles.get(tag.attributes.get("w:val") ?? "");
            paragraph.heading = Boolean(paragraphStyle?.heading) || /^heading\s*\d|^Heading\d$/i.test(tag.attributes.get("w:val") ?? "");
          }
          break;
        case "w:ind":
          if (paragraph && !run) paragraph.left = Number(tag.attributes.get("w:left") ?? tag.attributes.get("w:start") ?? 0) / TWIPS || 0;
          break;
        case "w:spacing":
          if (paragraph && !run) paragraph.spaceBefore = Number(tag.attributes.get("w:before") ?? 0) / TWIPS || 0;
          break;
        case "w:numPr":
          if (paragraph) paragraph.listItem = true;
          break;
        case "w:r":
          run = tag.closing || tag.selfClosing ? null : { bold: null, size: null };
          break;
        case "w:b":
          if (run) run.bold = switchedOn(tag);
          break;
        case "w:sz":
          if (run) run.size = Number(tag.attributes.get("w:val")) / HALF_POINTS || null;
          break;
        case "w:t":
          inText = !tag.closing && !tag.selfClosing;
          break;
        case "w:tab":
          // A tab inside a run moves to the next tab stop; "w:tab" in paragraph properties only defines one.
          if (paragraph && run) paragraph.segments.push("");
          break;
        case "w:br":
        case "w:cr":
          if (paragraph && run) paragraph.segments[paragraph.segments.length - 1] += " ";
          break;
      }
    },
    (text) => {
      const paragraph = open.at(-1);
      if (skipDepth > 0 || !inText || !paragraph || !run) return;
      paragraph.segments[paragraph.segments.length - 1] += text;
      const size = run.size ?? paragraphStyle?.size ?? defaultSize;
      const bold = run.bold ?? paragraphStyle?.bold ?? false;
      const letters = text.replace(/\s/g, "").length;
      paragraph.size = Math.max(paragraph.size, size);
      paragraph.letters += letters;
      if (bold) paragraph.boldLetters += letters;
    },
  );
  return paragraphs;
}

/** A paragraph as a line; null when it holds no text. */
function lineOf(paragraph: Paragraph, extraParts: string[] = []): Line | null {
  const size = paragraph.size || DEFAULT_SIZE;
  const texts = [...paragraph.segments, ...extraParts].map((text) => normalizeText(text));
  if (paragraph.listItem && texts[0] !== undefined && !/^\s*[•·▪◦●○■□►▸➢➤✓✔-]/u.test(texts[0])) texts[0] = `• ${texts[0]}`;
  let left = paragraph.left;
  const parts = texts.map((text) => {
    const part = { text, left, right: left + text.trim().length * size * LETTER_WIDTH_SHARE };
    left = part.right + size;
    return part;
  });
  return lineFromParts(parts, {
    size,
    bold: paragraph.letters > 0 && paragraph.boldLetters / paragraph.letters > 0.5,
    gapAbove: paragraph.spaceBefore / size,
    page: 1,
    column: 0,
    styleHeading: paragraph.heading,
  });
}

/** Paragraphs as lines; a table row whose cells each hold one paragraph becomes one line with a part per cell. */
function linesOf(paragraphs: readonly Paragraph[]): Line[] {
  const lines: Line[] = [];
  for (let index = 0; index < paragraphs.length; index++) {
    const paragraph = paragraphs[index]!;
    if (paragraph.cell === null) {
      const line = lineOf(paragraph);
      if (line) lines.push(line);
      continue;
    }
    // The paragraphs of one table row: their cell ids share "table#row".
    const row = paragraph.cell.replace(/#\d+$/, "");
    let end = index;
    while (end + 1 < paragraphs.length && paragraphs[end + 1]!.cell?.replace(/#\d+$/, "") === row) end++;
    const rowParagraphs = paragraphs.slice(index, end + 1).filter((p) => p.segments.join("").trim());
    const cells = new Set(rowParagraphs.map((p) => p.cell));
    if (rowParagraphs.length > 1 && cells.size === rowParagraphs.length) {
      const [first, ...rest] = rowParagraphs;
      const line = lineOf(first!, rest.flatMap((p) => p.segments));
      if (line) lines.push({ ...line, bold: line.bold || rest.some((p) => p.boldLetters / Math.max(p.letters, 1) > 0.5) });
    } else {
      for (const cellParagraph of rowParagraphs) {
        const line = lineOf(cellParagraph);
        if (line) lines.push(line);
      }
    }
    index = end;
  }
  return lines;
}

/** Web and e-mail addresses the document links to. */
function linkTargetsOf(relationsXml: string | undefined): string[] {
  const targets: string[] = [];
  if (!relationsXml) return targets;
  walkXml(
    relationsXml,
    (tag) => {
      const target = tag.attributes.get("Target");
      if (tag.name === "Relationship" && tag.attributes.get("TargetMode") === "External" && target && /^(?:https?|mailto|tel):/i.test(target)) targets.push(target);
    },
    () => {},
  );
  return targets;
}

/** The DOCX file's lines and the addresses it links to. Throws when the file is not a readable DOCX. */
export async function readDocx(data: Uint8Array): Promise<ReadDocument> {
  const names = zipFileNames(data);
  if (!names.includes(DOCUMENT)) throw new Error("Not a Word document: the archive has no word/document.xml.");
  const headers = names.filter((name) => /^word\/header\d*\.xml$/.test(name)).sort();
  const texts = await readZipTexts(data, [DOCUMENT, STYLES, RELATIONS, ...headers], MAX_PART_BYTES);
  const { styles, defaultSize } = stylesOf(texts.get(STYLES));
  const headerLines: Line[] = [];
  const seen = new Set<string>();
  for (const header of headers) {
    for (const line of linesOf(paragraphsOf(texts.get(header) ?? "", styles, defaultSize))) {
      if (!seen.has(line.text)) headerLines.push(line);
      seen.add(line.text);
    }
  }
  const lines = [...headerLines, ...linesOf(paragraphsOf(texts.get(DOCUMENT)!, styles, defaultSize))];
  // Word wraps a paragraph itself, so a paragraph is a whole line: none reaches an edge that would make the next one its continuation.
  for (const line of lines) line.columnRight = Number.POSITIVE_INFINITY;
  return { lines, pages: 1, twoColumnPages: [], warnings: [], links: linkTargetsOf(texts.get(RELATIONS)) };
}
