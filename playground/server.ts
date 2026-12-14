import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import { matchResume, parseJobDescription, parseResume, type MatchOptions, type MatchPart } from "../src/index.js";

/**
 * The resuma-parser playground: a page where contributors write a job description, drop in résumés and see the scores and the
 * parsed data, from the library's own source in this working copy. Started with `npm run playground`, which restarts
 * this server whenever a source file changes; the page notices the restart and runs the same résumés again, so a change
 * to the parser shows its effect straight away.
 *
 * Résumés stay on this machine: the server listens on 127.0.0.1 only, keeps nothing on disk and sends nothing anywhere.
 */

const PUBLIC = path.join(import.meta.dirname, "public");
const DEFAULT_PORT = 5178;
/** The most a request may carry: a few résumés of a few megabytes each, base64-encoded. */
const MAX_BODY_BYTES = 40 * 1024 * 1024;
const MAX_FILES = 25;
const STATIC_FILES: Record<string, { file: string; type: string }> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
};
const PARTS: MatchPart[] = ["skills", "keywords", "experience", "education"];

/** When this server started: the page compares it between polls to notice a restart after a code change. */
const startedAt = new Date().toISOString();

class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** What the page sends to analyse: a job description, optional weights, and résumé files as base64. */
interface AnalyzeRequest {
  job: string;
  weights?: Partial<Record<MatchPart, number>>;
  files: { name: string; data: string }[];
}

/** The body checked and turned into an analysis request; a RequestError explains what is wrong with it. */
function analyzeRequestOf(body: unknown): AnalyzeRequest {
  if (!body || typeof body !== "object") throw new RequestError(400, "Send a JSON object with job and files.");
  const { job, weights, files } = body as Record<string, unknown>;
  if (typeof job !== "string") throw new RequestError(400, "job must be text (it may be empty).");
  if (!Array.isArray(files) || !files.length) throw new RequestError(400, "Add at least one résumé.");
  if (files.length > MAX_FILES) throw new RequestError(400, `Send at most ${MAX_FILES} résumés at once.`);
  const checkedFiles = files.map((file, index) => {
    const { name, data } = (file ?? {}) as Record<string, unknown>;
    if (typeof name !== "string" || typeof data !== "string") throw new RequestError(400, `Résumé ${index + 1} needs a name and base64 data.`);
    return { name, data };
  });
  const checkedWeights: Partial<Record<MatchPart, number>> = {};
  if (weights && typeof weights === "object") {
    for (const part of PARTS) {
      const value = (weights as Record<string, unknown>)[part];
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) checkedWeights[part] = value;
    }
  }
  return { job, weights: checkedWeights, files: checkedFiles };
}

/** Parses every résumé and, when there is a job description, scores each against it. */
export async function analyze(request: AnalyzeRequest) {
  const job = request.job.trim() ? parseJobDescription(request.job) : null;
  const options: MatchOptions = { weights: request.weights };
  const results = [];
  for (const file of request.files) {
    const resume = await parseResume(Buffer.from(file.data, "base64"));
    results.push({ name: file.name, resume, match: job ? matchResume(resume, job, options) : null });
  }
  return { job, results };
}

/** The commit this working copy is on and how many source files have changes not yet committed; null outside git. */
async function gitState(): Promise<{ commit: string | null; changedFiles: number } | null> {
  const git = promisify(execFile);
  const cwd = path.join(import.meta.dirname, "..");
  try {
    const status = await git("git", ["status", "--porcelain", "--", "src"], { cwd });
    const commit = await git("git", ["rev-parse", "--short", "HEAD"], { cwd }).then(
      (result) => result.stdout.trim(),
      () => null, // a repository with no commits yet
    );
    return { commit, changedFiles: status.stdout.split("\n").filter(Boolean).length };
  } catch {
    return null;
  }
}

async function readBody(request: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new RequestError(413, `The résumés are larger than ${MAX_BODY_BYTES / 1024 / 1024} MB together.`);
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function send(response: http.ServerResponse, status: number, body: string | Buffer, type: string) {
  response.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    // The page loads only its own files and talks only to this server.
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
  });
  response.end(body);
}

const sendJson = (response: http.ServerResponse, status: number, value: unknown) => send(response, status, JSON.stringify(value), "application/json; charset=utf-8");

/**
 * The playground server. Only requests addressed to this machine are answered (the Host header must be localhost or
 * 127.0.0.1), so a web page elsewhere cannot reach it through a renamed address.
 */
export function createPlaygroundServer(): http.Server {
  return http.createServer(async (request, response) => {
    try {
      const host = (request.headers.host ?? "").replace(/:\d+$/, "");
      if (host !== "localhost" && host !== "127.0.0.1") throw new RequestError(403, "The playground only answers requests to localhost.");
      const url = new URL(request.url ?? "/", "http://localhost");
      if (request.method === "GET" && STATIC_FILES[url.pathname]) {
        const { file, type } = STATIC_FILES[url.pathname]!;
        return send(response, 200, await readFile(path.join(PUBLIC, file)), type);
      }
      if (request.method === "GET" && url.pathname === "/api/status") {
        const packageJson = JSON.parse(await readFile(path.join(import.meta.dirname, "..", "package.json"), "utf8")) as { version: string };
        return sendJson(response, 200, { version: packageJson.version, startedAt, git: await gitState() });
      }
      if (request.method === "POST" && url.pathname === "/api/analyze") {
        let body: unknown;
        try {
          body = JSON.parse(await readBody(request));
        } catch (error) {
          if (error instanceof RequestError) throw error;
          throw new RequestError(400, "The request is not valid JSON.");
        }
        return sendJson(response, 200, await analyze(analyzeRequestOf(body)));
      }
      throw new RequestError(404, "Nothing here.");
    } catch (error) {
      if (error instanceof RequestError) return sendJson(response, error.status, { error: error.message });
      return sendJson(response, 500, { error: `The playground failed: ${error instanceof Error ? error.message : String(error)}` });
    }
  });
}

/** The port from `--port <n>` or RESUMA_PARSER_PLAYGROUND_PORT, else the default. */
function portOf(argv: readonly string[]): number {
  const index = argv.indexOf("--port");
  const value = index >= 0 ? argv[index + 1] : process.env.RESUMA_PARSER_PLAYGROUND_PORT;
  const port = Number(value ?? DEFAULT_PORT);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT;
}

// Started directly (npm run playground), not imported by a test.
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const port = portOf(process.argv.slice(2));
  createPlaygroundServer().listen(port, "127.0.0.1", () => {
    process.stdout.write(`resuma-parser playground: http://localhost:${port}\nResumes stay on this machine. Edit src/ and the page runs them again.\n`);
  });
}
