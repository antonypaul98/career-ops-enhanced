import fs from "node:fs";
import {
  careerOpsRoot,
  readReport,
  findApplication,
} from "@/lib/career-ops";
import { findNumberedReportFile } from "@/lib/report-files.mjs";
import { reportDigest } from "@/lib/qualification-evidence.mjs";
import {
  postingIdentity,
  compareQualificationReports,
} from "@/lib/qualification-comparison.mjs";
import { matchFromReport } from "@/lib/qualification-match.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(req: Request) {
  const host = req.headers.get("host") || "";

  if (
    !/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host) ||
    req.headers.get("origin") !== `http://${host}`
  ) {
    return reply({ error: "Local same-origin requests only." }, 403);
  }

  try {
    const body = await req.json();

    const {
      reportId,
      beforeNum,
      afterNum,
      digest,
    } = body;

    if (
      ![reportId, beforeNum, afterNum].every(
        v => typeof v === "string" && /^\d{1,9}$/.test(v)
      ) ||
      typeof digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(digest) ||
      Number(beforeNum) === Number(afterNum)
    ) {
      return reply({ error: "Invalid comparison request." }, 400);
    }

    if (!findApplication(reportId)) {
      return reply({ error: "Application unavailable." }, 404);
    }

    const current = readReport(reportId);

    if (!current) {
      return reply({ error: "Current report unavailable." }, 404);
    }

    const root = careerOpsRoot();
    const beforeFile = findNumberedReportFile(root, beforeNum);
    const afterFile = findNumberedReportFile(root, afterNum);

    if (!beforeFile || !afterFile) {
      return reply({ error: "Comparison reports unavailable." }, 404);
    }

    if (
      fs.statSync(beforeFile).size > 1000000 ||
      fs.statSync(afterFile).size > 1000000
    ) {
      return reply({ error: "Report exceeds comparison limit." }, 413);
    }

    const before = fs.readFileSync(
      /* turbopackIgnore: true */ beforeFile, "utf8"
    );

    const after = fs.readFileSync(
      /* turbopackIgnore: true */ afterFile, "utf8"
    );

    if (reportDigest(before) !== digest) {
      return reply({ error: "Original report has changed." }, 409);
    }

    const first = postingIdentity(before);
    const second = postingIdentity(after);
    const active = postingIdentity(current.content);

    if (!first || !second || !active ||
        first.url !== second.url ||
        first.url !== active.url) {
      return reply({ error: "Posting identity mismatch." }, 409);
    }

    const comparison = compareQualificationReports(before, after);

    if (!comparison) {
      return reply({
        ok: true,
        comparable: false,
        before: matchFromReport(before)?.percentage ?? null,
        after: matchFromReport(after)?.percentage ?? null,
        message: "Requirements changed or comparison data is incomplete.",
      });
    }

    return reply({
      ok: true,
      comparable: true,
      ...comparison,
    });

  } catch {
    return reply({ error: "Comparison unavailable." }, 400);
  }
}
