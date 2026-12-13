/**
 * Reads named files out of a ZIP archive (a DOCX file is one), with the decompression built into browsers and Node
 * (`DecompressionStream`), so the same code runs in both. Only what a DOCX needs: stored and deflated entries, no
 * encryption, no ZIP64. Each file's unpacked size is capped, so a crafted archive cannot fill memory.
 */

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
/** The end-of-directory record sits in the last 22 bytes plus a comment of up to 64 KiB. */
const END_SEARCH_BYTES = 22 + 0xffff;
const STORED = 0;
const DEFLATED = 8;

export class ZipError extends Error {}

const utf8 = new TextDecoder("utf-8");

interface DirectoryEntry {
  offset: number;
  method: number;
  compressedSize: number;
}

/** Every file name in the archive with where its entry starts. */
function directoryOf(zip: Uint8Array): Map<string, DirectoryEntry> {
  const bytes = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = -1;
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - END_SEARCH_BYTES); at--) {
    if (bytes.getUint32(at, true) === END_OF_DIRECTORY) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new ZipError("Not a ZIP archive: no end-of-directory record.");
  const count = bytes.getUint16(end + 10, true);
  let at = bytes.getUint32(end + 16, true);
  const files = new Map<string, DirectoryEntry>();
  for (let index = 0; index < count; index++) {
    if (at + 46 > zip.length || bytes.getUint32(at, true) !== DIRECTORY_ENTRY) throw new ZipError("Damaged ZIP directory.");
    const method = bytes.getUint16(at + 10, true);
    const compressedSize = bytes.getUint32(at + 20, true);
    const nameLength = bytes.getUint16(at + 28, true);
    const extraLength = bytes.getUint16(at + 30, true);
    const commentLength = bytes.getUint16(at + 32, true);
    const offset = bytes.getUint32(at + 42, true);
    const name = utf8.decode(zip.subarray(at + 46, at + 46 + nameLength));
    files.set(name, { offset, method, compressedSize });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

/** A deflated entry unpacked, stopping with an error as soon as it grows past `maxBytes`. */
async function inflated(packed: Uint8Array, maxBytes: number, name: string): Promise<Uint8Array> {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel();
        throw new ZipError(`${name} is larger than ${maxBytes} bytes.`);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof ZipError) throw error;
    throw new ZipError(`Could not unpack ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const unpacked = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    unpacked.set(chunk, at);
    at += chunk.length;
  }
  return unpacked;
}

/** The archive's files that exist among `names`, unpacked as text. Each is cut off at `maxBytes` with an error. */
export async function readZipTexts(data: Uint8Array, names: readonly string[], maxBytes: number): Promise<Map<string, string>> {
  const bytes = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const directory = directoryOf(data);
  const texts = new Map<string, string>();
  for (const name of names) {
    const entry = directory.get(name);
    if (!entry) continue;
    const at = entry.offset;
    if (at + 30 > data.length || bytes.getUint32(at, true) !== LOCAL_HEADER) throw new ZipError(`Damaged ZIP entry: ${name}`);
    const start = at + 30 + bytes.getUint16(at + 26, true) + bytes.getUint16(at + 28, true);
    const packed = data.subarray(start, start + entry.compressedSize);
    let unpacked: Uint8Array;
    if (entry.method === STORED) unpacked = packed;
    else if (entry.method === DEFLATED) unpacked = await inflated(packed, maxBytes, name);
    else throw new ZipError(`Unsupported ZIP compression method ${entry.method} for ${name}.`);
    if (unpacked.length > maxBytes) throw new ZipError(`${name} is larger than ${maxBytes} bytes.`);
    texts.set(name, utf8.decode(unpacked));
  }
  return texts;
}

/** The names of every file in the archive. */
export function zipFileNames(data: Uint8Array): string[] {
  return [...directoryOf(data).keys()];
}
