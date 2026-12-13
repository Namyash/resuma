import { crc32, deflateRawSync } from "node:zlib";

/**
 * Builds small synthetic Word (.docx) files for the tests: a ZIP of the few XML parts a reader needs, written without
 * compression. No real résumé is used anywhere in the test suite.
 */

export interface DocxParagraph {
  text: string | string[];
  bold?: boolean;
  /** Text size in points. */
  size?: number;
  /** A paragraph style id, e.g. "Heading1". */
  style?: string;
  listItem?: boolean;
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One paragraph's XML; an array of texts is joined with tabs (as a right-aligned date is). */
function paragraphXml(paragraph: DocxParagraph): string {
  const runProperties = `${paragraph.bold ? "<w:b/>" : ""}${paragraph.size ? `<w:sz w:val="${paragraph.size * 2}"/>` : ""}`;
  const texts = Array.isArray(paragraph.text) ? paragraph.text : [paragraph.text];
  const runs = texts.map((text, index) => `<w:r><w:rPr>${runProperties}</w:rPr>${index > 0 ? "<w:tab/>" : ""}<w:t xml:space="preserve">${escape(text)}</w:t></w:r>`).join("");
  const properties = `${paragraph.style ? `<w:pStyle w:val="${paragraph.style}"/>` : ""}${paragraph.listItem ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ""}`;
  return `<w:p>${properties ? `<w:pPr>${properties}</w:pPr>` : ""}${runs}</w:p>`;
}

/** A table row of single-paragraph cells. */
export const tableRow = (cells: string[]): string => `<w:tbl><w:tr>${cells.map((cell) => `<w:tc>${paragraphXml({ text: cell })}</w:tc>`).join("")}</w:tr></w:tbl>`;

/** A ZIP archive of the given files, stored as they are or compressed the way Word saves them (`compressed`). */
export function makeZip(files: Record<string, string>, compressed = false): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name, "utf8");
    const raw = Buffer.from(content, "utf8");
    const checksum = crc32(raw);
    const data = compressed ? deflateRawSync(raw) : raw;
    const method = compressed ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}

const NAMESPACES =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/** A .docx file with the given body (paragraphs, or raw XML for tables), optional header lines and external links. */
export function makeDocx(body: (DocxParagraph | string)[], options: { header?: string[]; links?: string[]; compressed?: boolean } = {}): Uint8Array {
  const bodyXml = body.map((item) => (typeof item === "string" ? item : paragraphXml(item))).join("");
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NAMESPACES}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style></w:styles>`;
  const relations = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${(options.links ?? [])
    .map((link, index) => `<Relationship Id="rLink${index}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escape(link)}" TargetMode="External"/>`)
    .join("")}</Relationships>`;
  const files: Record<string, string> = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`,
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NAMESPACES}><w:body>${bodyXml}</w:body></w:document>`,
    "word/styles.xml": styles,
    "word/_rels/document.xml.rels": relations,
  };
  if (options.header) files["word/header1.xml"] = `<?xml version="1.0" encoding="UTF-8"?><w:hdr ${NAMESPACES}>${options.header.map((text) => paragraphXml({ text })).join("")}</w:hdr>`;
  return makeZip(files, options.compressed);
}
