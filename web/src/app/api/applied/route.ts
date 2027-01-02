import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { POST as setStatus } from "@/app/api/status/route";
import { readAppliedReport } from "@/lib/applied-report.mjs";
import { careerOpsRoot, findApplication, rootScript } from "@/lib/career-ops";
import { localISODate } from "@/lib/followups";
import { setInboxSkip } from "@/lib/inbox-skip.mjs";
import { addTrackerRow, keepLinkInNotes, readJob } from "@/lib/record-application.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Record an application the user sent themselves for a job with no tracker row.
// The row is added by the core merge, then /api/status marks it Applied, so the
// dated note, the status log and the first follow-up are the same as for any
// other self-reported application. Nothing is sent to an employer.
export async function POST(req: Request) {
  let body: { job?: unknown; applied?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  // Both halves are checked first: a refused report must not leave a row behind.
  const job = readJob(body?.job);
  if (!job.ok) return NextResponse.json({ error: job.error }, { status: 400 });
  const today = localISODate();
  const report = readAppliedReport(body.applied, today);
  if (!report.ok) return NextResponse.json({ error: report.error }, { status: 400 });

  const root = careerOpsRoot();
  const scripts = { reserve: rootScript("reserve-report-num"), merge: rootScript("merge-tracker") };
  if (![scripts.reserve, scripts.merge, rootScript("set-status")].every((file) => fs.existsSync(file))) {
    return NextResponse.json(
      { error: "Recording an application needs the career-ops scripts; this root has data only.", code: "core-script-missing" },
      { status: 503 },
    );
  }

  const row = await addTrackerRow({ root, scripts, today, job });
  if (row.kind === "failed") {
    // May hold absolute paths, so it goes to the server log only.
    console.error(`/api/applied: ${row.detail}`);
    return NextResponse.json(
      { error: "This was not recorded: your tracker could not be updated. Try again in a moment. If it keeps failing, run: node verify-pipeline.mjs" },
      { status: 500 },
    );
  }
  if (row.kind === "exists") {
    const app = findApplication(row.n);
    return NextResponse.json(
      {
        error: "This job is already in your tracker.",
        code: "already-tracked",
        existing: { n: row.n, company: app?.company ?? job.company, role: app?.role ?? job.role, status: app?.status ?? "" },
      },
      { status: 409 },
    );
  }

  const saved = await setStatus(
    new Request(new URL("/api/status", req.url), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ n: row.n, status: "Applied", applied: body.applied }),
    }),
  );
  if (!saved.ok) {
    return NextResponse.json(
      { error: `The job was added as #${row.n}, but not yet marked as applied. Open it and choose Applied.`, code: "added-not-applied", n: row.n },
      { status: 500 },
    );
  }

  // Done with in the inbox. Losing this only leaves the job listed there.
  let inboxCleared = true;
  const lockModule = rootScript("pipeline-lock");
  if (job.url) {
    const cleared = await setInboxSkip(path.join(root, "data", "pipeline.md"), job.url, true, { lockModule }).catch(() => null);
    inboxCleared = cleared?.ok === true || (cleared !== null && (cleared.error === "unmatched" || cleared.error === "not-found"));
  }
  const linkSaved = !job.url || Boolean(findApplication(row.n)?.applyLink) ||
    (await keepLinkInNotes({ root, script: rootScript("set-status"), n: row.n, url: job.url }));
  return NextResponse.json({ ok: true, n: row.n, inboxCleared, linkSaved });
}
