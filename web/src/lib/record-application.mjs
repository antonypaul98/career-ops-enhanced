// An application for a job that has no tracker row yet: one in the inbox that was
// never scored, or one the user found elsewhere.
//
// The row goes through merge-tracker.mjs, the only writer allowed to add one, from
// a temporary additions folder so nothing else that is waiting gets merged with it.
// --add-only makes a similar row an answer ("it is already #12"), never an update.

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { postingUrl } from "./inbox-skip.mjs";

const MAX_TEXT = 200;
const STEP_TIMEOUT_MS = 30_000;
const LOCK_WAIT_MS = "10000";
const HEADER = "num\tdate\tcompany\trole\tstatus\tscore\tpdf\treport\tnotes\turl";

/** @param {unknown} value */
function oneLine(value) {
  return typeof value === "string" ? value.replace(/[\s\0]+/g, " ").trim() : "";
}

/**
 * @param {unknown} job  `{company, role, url}` from the request body
 * @returns {{ok: true, company: string, role: string, url: string} | {ok: false, error: string}}
 */
export function readJob(job) {
  const raw = /** @type {{company?: unknown, role?: unknown, url?: unknown}} */ (job && typeof job === "object" ? job : {});
  const company = oneLine(raw.company);
  const role = oneLine(raw.role);
  // "?" and dashes mean "unknown" in the tracker, and would match unrelated rows.
  if (!/[\p{L}\p{N}]/u.test(company)) return { ok: false, error: "Enter the company's name." };
  if (!/[\p{L}\p{N}]/u.test(role)) return { ok: false, error: "Enter the job title." };
  if (company.length > MAX_TEXT || role.length > MAX_TEXT) {
    return { ok: false, error: `Keep the company and job title under ${MAX_TEXT} characters each.` };
  }
  const given = typeof raw.url === "string" ? raw.url.trim() : "";
  const url = given ? postingUrl(given) : "";
  if (url === null || /\s/.test(url)) return { ok: false, error: "The job link must start with http:// or https://. You can also leave it empty." };
  return { ok: true, company, role, url: url.replaceAll("|", "%7C") };
}

/**
 * @param {string} script
 * @param {string[]} args
 * @param {{root: string, env?: Record<string, string>}} options
 * @returns {Promise<{code: number, stdout: string, stderr: string}>}
 */
function runCore(script, args, { root, env = {} }) {
  return new Promise((resolve) => {
    execFile(process.execPath, [script, ...args], {
      cwd: root,
      timeout: STEP_TIMEOUT_MS,
      env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_TRACKER_LOCK_TIMEOUT_MS: LOCK_WAIT_MS, ...env },
    }, (error, stdout, stderr) => {
      const code = typeof error?.code === "number" ? error.code : error ? -1 : 0;
      resolve({ code, stdout: stdout || "", stderr: stderr || "" });
    });
  });
}

/**
 * Add one tracker row, or name the row that already covers this job.
 *
 * @param {{root: string, scripts: {reserve: string, merge: string}, today: string,
 *          job: {company: string, role: string, url: string}}} input
 * @returns {Promise<{kind: "added" | "exists", n: string} | {kind: "failed", detail: string}>}
 */
export async function addTrackerRow({ root, scripts, today, job }) {
  const reserved = await runCore(scripts.reserve, [], { root });
  const num = reserved.stdout.trim();
  if (reserved.code !== 0 || !/^\d{3,}$/.test(num)) {
    return { kind: "failed", detail: `reserve-report-num.mjs exited ${reserved.code}: ${reserved.stderr.trim()}` };
  }
  const additions = fs.mkdtempSync(path.join(os.tmpdir(), "career-ops-applied-"));
  try {
    const row = [num, today, job.company, job.role, "Evaluated", "N/A", "❌", "—", "Added in the dashboard, not scored", job.url];
    fs.writeFileSync(path.join(additions, `${num}-applied.tsv`), `${HEADER}\n${row.join("\t")}\n`, "utf8");
    const merged = await runCore(scripts.merge, ["--add-only"], { root, env: { CAREER_OPS_ADDITIONS: additions } });
    // The row number is read from what the merge says it did. Anything else, a
    // zero exit included, is not evidence that the job is in the tracker.
    const added = /^➕ Add #(\d+):/m.exec(merged.stdout);
    const exists = /^ALREADY_TRACKED #(\d+)$/m.exec(merged.stdout);
    if (merged.code === 0 && added) return { kind: "added", n: added[1] };
    if (merged.code === 0 && exists) return { kind: "exists", n: exists[1] };
    return { kind: "failed", detail: `merge-tracker.mjs exited ${merged.code}: ${merged.stderr.trim()}` };
  } finally {
    fs.rmSync(additions, { recursive: true, force: true });
    await runCore(scripts.reserve, ["--release", num], { root });
  }
}

/**
 * A tracker without a URL column drops the link when a row is added, so it goes
 * in Notes. Done after the merge: a link there would count as evidence in the
 * duplicate check.
 *
 * @param {{root: string, script: string, n: string, url: string}} input
 * @returns {Promise<boolean>}
 */
export async function keepLinkInNotes({ root, script, n, url }) {
  const result = await runCore(script, ["--row", n, "Applied", "--source", "web", "--note", `Link: ${url}`, "--json"], { root });
  return result.code === 0;
}
