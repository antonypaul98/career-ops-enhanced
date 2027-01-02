import { link, lstat, mkdir, open, unlink } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createProcessTreeStopper } from "./process-tree.mjs";
import { assertNotEvaluationOnly } from './evaluation-only-boundary.mjs';
import { assertEvaluationSourcesCurrent } from "./evaluation-source-snapshot.mjs";

const HEADER = "num\tdate\tcompany\trole\tstatus\tscore\tpdf\treport\tnotes\turl";

function abortError(message) {
  return Object.assign(new Error(message), { code: "ABORT_ERR" });
}

function slugify(value) {
  const slug = String(value).toLowerCase().normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  if (!slug) throw new Error("Company name does not produce a safe report slug.");
  return slug;
}

function safeCell(value, label) {
  const text = String(value ?? "");
  if (!text || /[\t\r\n]/.test(text)) throw new Error(`${label} must be one non-empty line.`);
  return text;
}

async function writeExclusiveAtomic(finalPath, data, fsOps = {}, beforePublish) {
  const mkdirFn = fsOps.mkdir ?? mkdir;
  const openFn = fsOps.open ?? open;
  const linkFn = fsOps.link ?? link;
  const unlinkFn = fsOps.unlink ?? unlink;
  await mkdirFn(path.dirname(finalPath), { recursive: true });
  const temporary = `${finalPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    const handle = await openFn(temporary, "wx", 0o600);
    try {
      await handle.writeFile(data, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    // File creation/sync can yield while candidate facts change. Validate at
    // the final publication boundary too, before a canonical path is visible.
    beforePublish?.();
    await linkFn(temporary, finalPath);
  } finally {
    // A write/sync/close/link failure must never strand a temp file. The final
    // path remains exclusive: link() fails rather than replacing an artifact.
    await unlinkFn(temporary).catch(() => {});
  }
}

function runScript(root, args, options = {}) {
  if (options.signal?.aborted) {
    return Promise.reject(abortError("Evaluation persistence was cancelled before starting a helper process."));
  }
  const spawnFn = options.spawnFn ?? spawn;
  const child = spawnFn(process.execPath, args, {
    cwd: root,
    env: { ...process.env, CAREER_OPS_ROOT: root },
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });
  const stopper = createProcessTreeStopper(child, options.stopOptions);
  let stdout = "";
  let stderr = "";
  let settled = false;
  child.stdout?.on("data", (chunk) => { stdout += String(chunk); });
  child.stderr?.on("data", (chunk) => { stderr += String(chunk); });

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      stopper.settled();
      options.signal?.removeEventListener("abort", onAbort);
    };
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback(value);
    };
    const onAbort = () => { void stopper.stop(); };

    options.signal?.addEventListener("abort", onAbort, { once: true });
    // Close the spawn -> listener registration race. If cancellation happened
    // in that interval, stop the just-created process tree immediately.
    if (options.signal?.aborted) onAbort();

    child.once("error", (error) => finish(reject, error));
    child.once("close", (code, signal) => {
      if (options.signal?.aborted) {
        return finish(reject, abortError("Evaluation persistence was cancelled; no false completion was recorded."));
      }
      if (code !== 0) {
        const error = new Error(`${path.basename(args[0])} failed (${signal || code}): ${stderr.trim().slice(0, 500)}`);
        if (code === 65 && /^EVALUATION_SOURCES_CHANGED:/m.test(stderr)) error.code = "EVALUATION_SOURCES_CHANGED";
        return finish(reject, error);
      }
      finish(resolve, { stdout, stderr });
    });
  });
}

async function reserve(root, options) {
  if (options.reserveFn) return options.reserveFn({ root, signal: options.signal });
  const result = await runScript(root, [path.join(root, "reserve-report-num.mjs")], options);
  const num = String(result.stdout).trim();
  if (!/^\d{3,}$/.test(num)) throw new Error("reserve-report-num.mjs returned an invalid report number.");
  return {
    num,
    release: () => runScript(root, [path.join(root, "reserve-report-num.mjs"), "--release", num], { ...options, signal: undefined }),
  };
}

/**
 * Persist one already-validated evaluation. The trusted backend determines every
 * path; no model-supplied path or report number crosses this boundary.
 */
export async function persistEvaluation({ root, payload, today, postedAt, signal, sourceSnapshot }, options = {}) {
  assertNotEvaluationOnly(payload);
  if (signal?.aborted) throw abortError("Evaluation persistence cancelled before validation.");

  // Validate every model-derived value before reserving a globally serialized
  // report number. Invalid envelopes cannot acquire or strand a reservation.
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(String(today || ""))) {
    throw new Error("Evaluation date must use YYYY-MM-DD.");
  }
  const company = safeCell(payload?.company, "Company");
  const role = safeCell(payload?.role, "Role");
  const note = safeCell(payload?.note, "Note");
  const postingUrl = safeCell(payload?.postingUrl, "Posting URL");
  const score = safeCell(payload?.score, "Score");
  const reportMarkdown = String(payload?.reportMarkdown ?? "");
  if (!reportMarkdown.trim()) throw new Error("Report markdown must be non-empty.");
  const slug = slugify(company);

  const assertCurrent = () => {
    if (signal?.aborted) throw abortError("Evaluation persistence was cancelled.");
    if (sourceSnapshot) assertEvaluationSourcesCurrent(sourceSnapshot, { signal });
  };
  // /api/run supplies the snapshot captured before prompt construction. Keep
  // the helper usable by existing already-validated offline callers as well.
  assertCurrent();
  const reservation = await reserve(root, { ...options, signal });
  try {
    const num = String(reservation.num);
    if (!/^\d{3,}$/.test(num)) throw new Error("Report reservation returned an invalid number.");
    if (signal?.aborted) throw abortError("Evaluation persistence cancelled after reservation.");

    const reportRelative = `reports/${num}-${slug}-${today}.md`;
    const reportPath = path.join(root, reportRelative);
    const additionPath = path.join(root, "batch", "tracker-additions", `${num}-${slug}.tsv`);
    const sourceGuardPath = additionPath + ".sources.json";
    const postedSegment = /^20\d{2}-\d{2}-\d{2}$/.test(String(postedAt || "")) ? `; posted: ${postedAt}` : "";
    const row = [
      num, today, company, role, "Evaluated", `${score}/5`, "❌",
      `[${num}](${reportRelative})`, note + postedSegment, postingUrl,
      ...(sourceSnapshot ? ["v1"] : []),
    ].join("\t");
    const addition = HEADER + (sourceSnapshot ? "\tevaluation_sources" : "") + "\n" + row + "\n";
    let reportWritten = false;
    let additionWritten = false;
    let sourceGuardWritten = false;
    try {
      // Reservation can wait on another process. Revalidate after that await,
      // immediately before creating any report or tracker-addition artifact.
      assertCurrent();
      await writeExclusiveAtomic(
        reportPath,
        reportMarkdown.endsWith("\n") ? reportMarkdown : reportMarkdown + "\n",
        options.fsOps,
        assertCurrent,
      );
      reportWritten = true;
      if (sourceSnapshot) {
        await writeExclusiveAtomic(sourceGuardPath, JSON.stringify({ version: 1,
          addition_sha256: createHash("sha256").update(addition).digest("hex"), snapshot: sourceSnapshot }),
        options.fsOps, assertCurrent);
        sourceGuardWritten = true;
      }
      await writeExclusiveAtomic(additionPath, addition, options.fsOps, assertCurrent);
      additionWritten = true;

      // The hook exists only to make the cancellation boundary deterministic in
      // tests. Re-check afterwards so cancellation can never start a merge.
      await options.beforeMergeFn?.({ root, signal });
      if (signal?.aborted) throw abortError("Evaluation persistence cancelled before tracker merge.");
      assertCurrent();
      const merged = options.mergeFn
        ? await options.mergeFn({ root, signal })
        : await runScript(root, [path.join(root, "merge-tracker.mjs")], { ...options, signal });
      // A merge that exits 0 may still have held this addition back: its sources
      // changed while it waited, and another pending one merged. Only an addition
      // that left the pending folder is in the tracker.
      if (!options.mergeFn && await lstat(additionPath).then(() => true, () => false)) {
        throw /Held back, NOT merged/.test(merged.stderr)
          ? Object.assign(new Error("Candidate or evaluation sources changed during this run. Run the evaluation again."), { code: "EVALUATION_SOURCES_CHANGED" })
          : new Error("the tracker was not updated. The report is kept; run node merge-tracker.mjs to see why.");
      }
      return { num, reportRelative, additionPath, merged };
    } catch (error) {
      // A stale evaluation must never remain queued for a later merge. Remove
      // only artifacts exclusively created by this invocation. Actual merge
      // failures still retain the report/addition pair for a safe retry.
      const stale = error?.code === "EVALUATION_SOURCES_CHANGED";
      // Another merge may already have archived this addition. Never remove a
      // report referenced by that committed tracker row during our late cleanup.
      const removedAddition = stale && additionWritten
        ? await unlink(additionPath).then(() => true, () => false) : false;
      if (sourceGuardWritten && (!additionWritten || removedAddition)) await unlink(sourceGuardPath).catch(() => {});
      if (reportWritten && (!additionWritten || removedAddition)) await unlink(reportPath).catch(() => {});
      throw error;
    }
  } finally {
    await reservation.release?.().catch(() => {});
  }
}
