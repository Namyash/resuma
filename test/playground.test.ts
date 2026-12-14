import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPlaygroundServer } from "../playground/server.js";
import { column, makePdf } from "./helpers/pdf.js";

let server: http.Server;
let base: string;

beforeAll(async () => {
  server = createPlaygroundServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** What /api/analyze answers, as far as these tests read it. */
interface AnalyzeResponse {
  job: { skills: string[] } | null;
  results: { name: string; resume: { name: string | null }; match: { score: number; skills: { matched: string[] } } | null }[];
}

const toBase64 = (bytes: Uint8Array | string) => Buffer.from(bytes).toString("base64");
const analyze = (body: unknown) => fetch(`${base}/api/analyze`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** A request with a Host header of our choosing (fetch does not allow setting it). */
function requestWithHost(host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = http.request(`${base}/api/status`, { headers: { host } }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    request.on("error", reject);
    request.end();
  });
}

describe("playground server", () => {
  it("serves the page with a strict content policy", async () => {
    const page = await fetch(`${base}/`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("resuma-parser playground");
    expect(page.headers.get("content-security-policy")).toContain("script-src 'self'");
    for (const file of ["/app.js", "/style.css"]) expect((await fetch(`${base}${file}`)).status).toBe(200);
  });

  it("reports the library version and when the code was loaded", async () => {
    const status = await (await fetch(`${base}/api/status`)).json();
    expect(status).toMatchObject({ version: expect.any(String), startedAt: expect.any(String) });
  });

  it("reads and scores several résumés against a job description", async () => {
    const pdf = await makePdf([
      [{ text: "Robin Hale", x: 50, top: 50, size: 20, bold: true }, ...column([{ text: "SKILLS", bold: true }, "Wound care, IV therapy, Epic", { text: "EXPERIENCE", bold: true }, ["Registered Nurse | City Hospital", "2019 - Present"]], { top: 90 })],
    ]);
    const response = await analyze({
      job: "Staff Nurse\nSkills: Wound care, IV therapy, Epic\nCare for patients on a surgical ward\n3+ years of experience",
      files: [
        { name: "nurse.pdf", data: toBase64(pdf) },
        { name: "chef.txt", data: toBase64("Sam Rivera\nSKILLS\nMenu planning, Food safety\nEXPERIENCE\nSous Chef   2017 - 2024") },
      ],
    });
    expect(response.status).toBe(200);
    const { job, results } = (await response.json()) as AnalyzeResponse;
    expect(job!.skills).toEqual(["Wound care", "IV therapy", "Epic"]);
    expect(results.map((result) => result.name)).toEqual(["nurse.pdf", "chef.txt"]);
    expect(results[0]!.resume.name).toBe("Robin Hale");
    expect(results[0]!.match!.skills.matched).toEqual(["Wound care", "IV therapy", "Epic"]);
    expect(results[0]!.match!.score).toBeGreaterThan(results[1]!.match!.score);
  });

  it("reads résumés without scoring them when there is no job description", async () => {
    const cv = "Alex Kim\nalex@example.com\nSKILLS\nSQL, Excel, Customer service";
    const { results } = (await (await analyze({ job: "", files: [{ name: "cv.txt", data: toBase64(cv) }] })).json()) as AnalyzeResponse;
    expect(results[0]).toMatchObject({ name: "cv.txt", match: null, resume: { name: "Alex Kim" } });
  });

  it("explains what is wrong with a bad request", async () => {
    expect(await (await analyze({ job: "x", files: [] })).json()).toEqual({ error: "Add at least one résumé." });
    expect((await analyze({ files: [{ name: "a" }] })).status).toBe(400);
    const notJson = await fetch(`${base}/api/analyze`, { method: "POST", body: "{not json" });
    expect(notJson.status).toBe(400);
    expect((await fetch(`${base}/nothing`)).status).toBe(404);
  });

  it("answers only requests addressed to this machine", async () => {
    expect(await requestWithHost("example.com")).toBe(403);
    expect(await requestWithHost("localhost:1234")).toBe(200);
  });

  it("refuses a request larger than its limit", async () => {
    const response = await fetch(`${base}/api/analyze`, { method: "POST", body: "x".repeat(41 * 1024 * 1024) });
    expect(response.status).toBe(413);
  });
});
