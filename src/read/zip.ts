import { inflateRawSync } from "node:zlib";

/**
 * Reads named files out of a ZIP archive (a DOCX file is one), using Node's own zlib. Only what a DOCX needs: stored and
 * deflated entries, no encryption, no ZIP64. Each file's unpacked size is capped, so a crafted archive cannot fill memory.
 */

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
/** The end-of-directory record sits in the last 22 bytes plus a comment of up to 64 KiB. */
const END_SEARCH_BYTES = 22 + 0xffff;
const STORED = 0;
const DEFLATED = 8;

export class ZipError extends Error {}

/** Every file name in the archive with where its entry starts. */
function directoryOf(zip: Buffer): Map<string, { offset: number; method: number; compressedSize: number }> {
  let end = -1;
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - END_SEARCH_BYTES); at--) {
    if (zip.readUInt32LE(at) === END_OF_DIRECTORY) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new ZipError("Not a ZIP archive: no end-of-directory record.");
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const files = new Map<string, { offset: number; method: number; compressedSize: number }>();
  for (let index = 0; index < count; index++) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== DIRECTORY_ENTRY) throw new ZipError("Damaged ZIP directory.");
    const method = zip.readUInt16LE(at + 10);
    const compressedSize = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const offset = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    files.set(name, { offset, method, compressedSize });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

/** The archive's files that exist among `names`, unpacked as text. Each is cut off at `maxBytes` with an error. */
export function readZipTexts(data: Uint8Array, names: readonly string[], maxBytes: number): Map<string, string> {
  const zip = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const directory = directoryOf(zip);
  const texts = new Map<string, string>();
  for (const name of names) {
    const entry = directory.get(name);
    if (!entry) continue;
    const at = entry.offset;
    if (at + 30 > zip.length || zip.readUInt32LE(at) !== LOCAL_HEADER) throw new ZipError(`Damaged ZIP entry: ${name}`);
    const start = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28);
    const packed = zip.subarray(start, start + entry.compressedSize);
    let unpacked: Buffer;
    if (entry.method === STORED) unpacked = packed;
    else if (entry.method === DEFLATED) {
      try {
        unpacked = inflateRawSync(packed, { maxOutputLength: maxBytes });
      } catch (error) {
        throw new ZipError(`Could not unpack ${name}: ${(error as Error).message}`);
      }
    } else throw new ZipError(`Unsupported ZIP compression method ${entry.method} for ${name}.`);
    if (unpacked.length > maxBytes) throw new ZipError(`${name} is larger than ${maxBytes} bytes.`);
    texts.set(name, unpacked.toString("utf8"));
  }
  return texts;
}

/** The names of every file in the archive. */
export function zipFileNames(data: Uint8Array): string[] {
  return [...directoryOf(Buffer.from(data.buffer, data.byteOffset, data.byteLength)).keys()];
}
