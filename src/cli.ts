import { matchResume, parseJobDescription } from "./match.js";
import { parseResume } from "./parse-node.js";

/**
 * The command-line tool: `resuma-parser <file>` prints the parsed résumé as JSON.
 *
 *   resuma-parser cv.pdf                  the whole result
 *   resuma-parser cv.pdf --no-text        without the résumé's full text
 *   resuma-parser cv.pdf --ascii          JSON with every non-ASCII character escaped (é), safe on any console
 *   resuma-parser a.pdf b.docx            several files: one JSON array
 *   resuma-parser a.pdf b.pdf --job ad.txt    each résumé scored against a job ad, best match first
 */

const USAGE = `Usage: resuma-parser <file...> [--job <file>] [--no-text] [--ascii] [--compact]

Parses PDF, DOCX or plain-text résumés and prints the result as JSON.

  --job <file>  score each résumé against a job ad (PDF, DOCX or text); with several résumés, best match first
  --no-text     leave out the résumé's full text
  --ascii       escape every non-ASCII character (for consoles that cannot show them)
  --compact     print the JSON on one line
  --help        show this help`;

const SWITCHES = ["--no-text", "--ascii", "--compact", "--help"];

/** JSON with every character outside ASCII written as a \\u escape, which any console can print and any JSON reader reads back. */
// Without the "u" flag the pattern sees UTF-16 units, so a character outside the basic plane becomes two escapes, as JSON writes it.
const asciiOnly = (json: string) => json.replace(/[^\x00-\x7e]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** The command line split into résumé files, switches and the job file; an error message when it cannot be read. */
function argumentsOf(argv: readonly string[]): { files: string[]; switches: Set<string>; job: string | null; error: string | null } {
  const files: string[] = [];
  const switches = new Set<string>();
  let job: string | null = null;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]!;
    if (arg === "--job") {
      const value = argv[++index];
      if (!value || value.startsWith("--")) return { files, switches, job, error: "--job needs the job ad's file after it." };
      job = value;
    } else if (arg.startsWith("--")) {
      if (!SWITCHES.includes(arg)) return { files, switches, job, error: `Unknown option: ${arg}` };
      switches.add(arg);
    } else files.push(arg);
  }
  return { files, switches, job, error: null };
}

async function main(argv: readonly string[]): Promise<number> {
  const { files, switches, job, error } = argumentsOf(argv);
  if (error) {
    process.stderr.write(`${error}\n\n${USAGE}\n`);
    return 1;
  }
  if (switches.has("--help") || !files.length) {
    process.stdout.write(`${USAGE}\n`);
    return switches.has("--help") ? 0 : 1;
  }

  let jobDescription = null;
  if (job) {
    const ad = await parseResume(job);
    if (!ad.text.trim()) {
      process.stderr.write(`resuma-parser: could not read the job ad ${job}: ${ad.diagnostics.warnings.join(" ") || "it has no text."}\n`);
      return 1;
    }
    jobDescription = parseJobDescription(ad.text);
  }

  const results = [];
  for (const file of files) {
    // The text is always read, as matching uses it; --no-text only leaves it out of the output.
    const resume = await parseResume(file);
    const match = jobDescription ? matchResume(resume, jobDescription) : undefined;
    results.push({ file, ...resume, text: switches.has("--no-text") ? "" : resume.text, ...(match ? { match } : {}) });
  }
  if (jobDescription) results.sort((a, b) => (b.match?.score ?? -1) - (a.match?.score ?? -1));

  const value = results.length === 1 ? results[0] : results;
  let json = JSON.stringify(value, null, switches.has("--compact") ? undefined : 2);
  if (switches.has("--ascii")) json = asciiOnly(json);
  process.stdout.write(`${json}\n`);
  // Exit 2 when any file could not be read at all, so scripts can tell.
  return results.some((result) => result.diagnostics.format === null || result.diagnostics.lineCount === 0) ? 2 : 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`resuma-parser: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  },
);
