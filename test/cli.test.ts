import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";

const run = promisify(execFile);
const CLI = path.join(import.meta.dirname, "..", "src", "cli.ts");
const folder = mkdtempSync(path.join(tmpdir(), "resuma-parser-cli-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** Runs the command-line tool from source; resolves with its output and exit code even when the code is not 0. */
async function cli(...args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
  try {
    const { stdout, stderr } = await run(process.execPath, ["--import", "tsx", CLI, ...args]);
    return { stdout, stderr, code: 0 };
  } catch (error) {
    const failed = error as { stdout: string; stderr: string; code: number };
    return { stdout: failed.stdout, stderr: failed.stderr, code: failed.code };
  }
}

describe("resuma-parser command", () => {
  it("prints the parsed résumé as JSON", async () => {
    const file = path.join(folder, "cv.txt");
    writeFileSync(file, "Dana Cruz\ndana@example.com\n\nEXPERIENCE\nBaker   2020 - 2024\n- Baked bread daily");
    const { stdout, code } = await cli(file, "--no-text");
    expect(code).toBe(0);
    const result = JSON.parse(stdout);
    expect(result).toMatchObject({ file, name: "Dana Cruz", text: "" });
    expect(result.experience[0].title).toBe("Baker");
  });

  it("escapes everything outside ASCII with --ascii", async () => {
    const file = path.join(folder, "accents.txt");
    writeFileSync(file, "Zoë Brontë\nzoe@example.com\nSKILLS\nCafé service ✓");
    const { stdout } = await cli(file, "--ascii", "--compact");
    expect(stdout).toMatch(/^[\x20-\x7e\n]*$/);
    expect(JSON.parse(stdout).name).toBe("Zoë Brontë");
  });

  it("shows help, and refuses unknown options", async () => {
    expect((await cli("--help")).stdout).toMatch(/Usage: resuma-parser/);
    const unknown = await cli("x.pdf", "--colour");
    expect(unknown.code).toBe(1);
    expect(unknown.stderr).toMatch(/Unknown option: --colour/);
  });

  it("scores résumés against a job ad, best match first", async () => {
    const strong = path.join(folder, "strong.txt");
    const weak = path.join(folder, "weak.txt");
    const ad = path.join(folder, "ad.txt");
    writeFileSync(strong, "Lee Park\nSKILLS\nBread, Pastry, Food safety\nEXPERIENCE\nBaker   2015 - 2024\n- Baked bread and pastry");
    writeFileSync(weak, "Sam Fox\nSKILLS\nTyping\nEXPERIENCE\nClerk   2022 - 2023\n- Filed papers");
    writeFileSync(ad, "Head Baker\nSkills: Bread, Pastry, Food safety\n5+ years of experience baking bread.");
    const { stdout, code } = await cli(weak, strong, "--job", ad, "--no-text");
    expect(code).toBe(0);
    const results = JSON.parse(stdout);
    expect(results.map((r: { file: string }) => r.file)).toEqual([strong, weak]);
    expect(results[0].match.skills.matched).toEqual(["Bread", "Pastry", "Food safety"]);
    expect(results[0].match.score).toBeGreaterThan(results[1].match.score);
  });

  it("refuses --job without a file", async () => {
    const { code, stderr } = await cli("cv.pdf", "--job");
    expect(code).toBe(1);
    expect(stderr).toMatch(/--job needs/);
  });

  it("exits with 2 when a file cannot be read", async () => {
    const { stdout, code } = await cli(path.join(folder, "nothing-here.pdf"));
    expect(code).toBe(2);
    expect(JSON.parse(stdout).diagnostics.warnings[0]).toMatch(/Could not read the input/);
  });
});
