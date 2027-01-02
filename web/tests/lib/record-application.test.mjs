// Recording an application for a job with no tracker row, against the real core
// scripts and a disposable data root. Fictional employers only.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { addTrackerRow, keepLinkInNotes, readJob } from "../../src/lib/record-application.mjs";
import { recordApplication } from "../../src/lib/pipeline-status.mjs";

const core = fileURLToPath(new URL("../../../", import.meta.url));
const scripts = { reserve: path.join(core, "reserve-report-num.mjs"), merge: path.join(core, "merge-tracker.mjs") };
const today = "2026-11-20";
const HEAD = "# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | Notes | URL |\n|---|---|---|---|---|---|---|---|---|---|\n";
const ROW = "| 7 | 2026-11-01 | Example Co | Platform Engineer | 4.2/5 | Evaluated | ❌ | — | mine | https://jobs.example.com/7 |\n";

function root(t, tracker) {
  for (const key of ["CAREER_OPS_TRACKER", "CAREER_OPS_DATA_DIR", "CAREER_OPS_REPORTS_DIR", "CAREER_OPS_BATCH_STATE"]) delete process.env[key];
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "career-ops-record-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  fs.mkdirSync(path.join(dir, "data"));
  const file = path.join(dir, "data", "applications.md");
  if (tracker) fs.writeFileSync(file, tracker);
  const add = (job) => addTrackerRow({ root: dir, scripts, today, job: { url: "", ...job } });
  const leftovers = () => fs.existsSync(path.join(dir, "reports")) ? fs.readdirSync(path.join(dir, "reports")) : [];
  return { dir, file, add, leftovers, read: () => fs.readFileSync(file, "utf8") };
}

test("a job that is in no tracker gets one unscored row, and no reservation is left", async (t) => {
  const f = root(t, HEAD + ROW);
  const result = await f.add({ company: "Second | Co", role: "Data Engineer", url: "https://jobs.example.org/2" });
  assert.deepEqual(result, { kind: "added", n: "8" });
  const row = f.read().split("\n").find((line) => line.startsWith("| 8 |"));
  assert.match(row, /\| Data Engineer \| N\/A \| Evaluated \| ❌ \| — \| Added in the dashboard, not scored \| https:\/\/jobs\.example\.org\/2 \|$/);
  assert.equal(row.split("|").length, 12, "a pipe in a name must not add a column");
  assert.ok(f.read().includes(ROW), "other rows are untouched");
  assert.deepEqual(f.leftovers(), []);
});

test("the first application starts the tracker on a clean install", async (t) => {
  const f = root(t);
  assert.deepEqual(await f.add({ company: "Example Co", role: "Platform Engineer" }), { kind: "added", n: "1" });
  assert.match(f.read(), /\| 1 \| 2026-11-20 \| Example Co \| Platform Engineer \| N\/A \|/);
});

test("a job already in the tracker is named, and its row is not changed", async (t) => {
  const f = root(t, HEAD + ROW);
  for (const job of [
    { company: "Example Co", role: "Platform Engineer" }, // no link: the row has one
    { company: "Renamed Co", role: "Other title", url: "https://jobs.example.com/7?utm_source=x" },
  ]) {
    assert.deepEqual(await f.add(job), { kind: "exists", n: "7" });
    assert.equal(f.read(), HEAD + ROW);
  }
  assert.equal((await f.add({ company: "Example Co", role: "Platform Engineer", url: "https://jobs.example.com/8" })).kind, "added",
    "another link at the same employer is another opening");
});

test("additions waiting in the normal folder are left alone", async (t) => {
  const f = root(t, HEAD + ROW);
  const waiting = path.join(f.dir, "batch", "tracker-additions", "009-other.tsv");
  fs.mkdirSync(path.dirname(waiting), { recursive: true });
  fs.writeFileSync(waiting, "num\tdate\tcompany\trole\tstatus\tscore\tpdf\treport\tnotes\n9\t2026-11-02\tWaiting Co\tAnalyst\tEvaluated\t3.0/5\t❌\t—\tx\n");
  await f.add({ company: "Second Co", role: "Data Engineer" });
  assert.ok(fs.existsSync(waiting));
  assert.doesNotMatch(f.read(), /Waiting Co/);
});

test("a tracker that cannot take a row is reported, never as saved", async (t) => {
  const f = root(t, "# Applications Tracker\n");
  const result = await f.add({ company: "Example Co", role: "Platform Engineer" });
  assert.equal(result.kind, "failed");
  assert.equal(f.read(), "# Applications Tracker\n");
  assert.deepEqual(f.leftovers(), []);
});

test("scoring the job later fills in its row and keeps what the user recorded", async (t) => {
  const f = root(t, HEAD + ROW);
  const url = "https://jobs.example.org/2";
  const { n } = await f.add({ company: "Second Co", role: "Data Engineer", url });
  fs.writeFileSync(f.file, f.read().replace("| N/A | Evaluated |", "| N/A | Applied |").replace("not scored |", "not scored; Applied 2026-11-18 (self-reported: confirmation page seen) |"));
  const additions = path.join(f.dir, "later");
  fs.mkdirSync(additions);
  fs.writeFileSync(path.join(additions, "9.tsv"), `num\tdate\tcompany\trole\tstatus\tscore\tpdf\treport\tnotes\turl\n9\t2026-11-21\tSecond Co\tData Engineer\tEvaluated\t4.1/5\t❌\t—\tscored\t${url}\n`);
  const merged = spawnSync(process.execPath, [scripts.merge], { cwd: f.dir, encoding: "utf8", env: { ...process.env, CAREER_OPS_ROOT: f.dir, CAREER_OPS_ADDITIONS: additions } });
  assert.equal(merged.status, 0, merged.stderr);
  const rows = f.read().split("\n").filter((line) => line.includes("Second Co"));
  assert.equal(rows.length, 1);
  assert.match(rows[0], new RegExp(`^\\| ${n} \\|.*\\| 4\\.1/5 \\| Applied \\|.*Applied 2026-11-18 \\(self-reported`));
});

test("the link is kept in Notes when the tracker has no URL column", async (t) => {
  const f = root(t, HEAD.replace(" URL |", "").replace("---|\n", "\n"));
  const { n } = await f.add({ company: "Example Co", role: "Platform Engineer", url: "https://jobs.example.com/7" });
  assert.doesNotMatch(f.read(), /jobs\.example\.com/);
  process.env.CAREER_OPS_TRACKER = f.file;
  t.after(() => delete process.env.CAREER_OPS_TRACKER);
  assert.equal(await keepLinkInNotes({ root: f.dir, script: path.join(core, "set-status.mjs"), n, url: "https://jobs.example.com/7" }), true);
  assert.match(f.read(), /not scored; Link: https:\/\/jobs\.example\.com\/7 \|/);
});

test("job details are checked before anything is written", () => {
  assert.deepEqual(readJob({ company: " Example\tCo\n", role: "Engineer", url: " https://e.example/a|b " }),
    { ok: true, company: "Example Co", role: "Engineer", url: "https://e.example/a%7Cb" });
  assert.equal(readJob({ company: "Ünïted 会社", role: "工程师" }).ok, true);
  for (const job of [null, {}, { company: "?", role: "Engineer" }, { company: "Example Co", role: "—" }, { company: ["x"], role: "Engineer" },
    { company: "x".repeat(201), role: "Engineer" }, { company: "Example Co", role: "Engineer", url: "javascript:alert(1)" },
    { company: "Example Co", role: "Engineer", url: "jobs.example.com/1" }]) {
    const result = readJob(job);
    assert.equal(result.ok, false, JSON.stringify(job));
    assert.ok(result.error);
  }
});

test("the dashboard only calls it recorded when the answer names the row", async () => {
  const reply = (status, body) => async () => new Response(JSON.stringify(body), { status });
  const call = (status, body) => recordApplication({ company: "Example Co", role: "Engineer", url: "" }, { on: today, proof: "page" }, reply(status, body));
  assert.deepEqual(await call(200, { ok: true, n: "8", inboxCleared: true, linkSaved: true }), { n: "8", note: "" });
  assert.match((await call(200, { ok: true, n: "8", inboxCleared: false })).note, /still listed in your inbox/);
  const existing = { n: "7", company: "Example Co", role: "Engineer", status: "Evaluated" };
  assert.deepEqual(await call(409, { code: "already-tracked", existing }), { existing });
  await assert.rejects(call(200, {}), /Could not confirm/);
  await assert.rejects(call(500, { error: "This was not recorded" }), /This was not recorded/);
});
