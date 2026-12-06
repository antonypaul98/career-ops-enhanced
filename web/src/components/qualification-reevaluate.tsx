"use client";

import { useEffect, useState } from "react";
import { useJobs } from "@/components/jobs/job-store";
import Link from "next/link";

type Comparison = {
  key: string;
  comparable?: boolean;
  before?: number | null;
  after?: number | null;
  improvement?: number;
  message?: string;
};

export function QualificationReevaluate({
  reportId,
  reportNumber,
  postingUrl,
  digest,
}: {
  reportId: string;
  reportNumber: string;
  postingUrl: string;
  digest: string;
}) {
  const { jobs, startJob } = useJobs();

  const prefix = `qualification:${reportId}:`;
  const batchId = `${prefix}${reportNumber}:${digest}`;

  const job = jobs.find(j =>
    j.batchId?.startsWith(prefix) &&
    j.input === postingUrl &&
    j.kind === "evaluate"
  );

  const running = jobs.some(j =>
    j.input === postingUrl &&
    j.kind === "evaluate" &&
    j.status === "running"
  );

  const baseline = job?.batchId?.match(
    /^qualification:\d{1,9}:(\d{1,9}):([a-f0-9]{64})$/
  );

  const beforeNum = baseline?.[1];
  const beforeDigest = baseline?.[2];
  const afterNum = job?.status === "done"
    ? job.result?.reportNum
    : undefined;

  const key = `${beforeNum}:${beforeDigest}:${afterNum}`;

  const [comparison, setComparison] =
    useState<Comparison | null>(null);

  useEffect(() => {
    if (!beforeNum || !beforeDigest || !afterNum) return;

    const controller = new AbortController();

    fetch("/api/qualification-comparison", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        reportId,
        beforeNum,
        afterNum,
        digest: beforeDigest,
      }),
    })
      .then(async response => {
        const result = await response.json();

        if (!response.ok || result.ok !== true) {
          throw new Error(result.error || "Comparison unavailable.");
        }

        if (!controller.signal.aborted) {
          setComparison({ ...result, key });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setComparison({
            key,
            message: "Unable to compare the saved reports.",
          });
        }
      });

    return () => controller.abort();
  }, [reportId, beforeNum, beforeDigest, afterNum, key]);

  const result = comparison?.key === key ? comparison : null;

  return (
    <div className="mt-5 space-y-3 border-t border-border pt-4">
      <button
        type="button"
        disabled={running}
        onClick={() => {
          if (!running && window.confirm(
            "Run one Antigravity evaluation with your current confirmed career evidence? This consumes model quota. No application will be submitted."
          )) {
            startJob({
              title: "Qualification re-evaluation",
              kind: "evaluate",
              input: postingUrl,
              page: `/pipeline/${reportId}`,
              batchId,
              strictAntigravity: true,
            });
          }
        }}
        className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-brand disabled:opacity-40"
      >
        {running ? "Re-evaluating..." : "Re-evaluate with Antigravity"}
      </button>

      <p className="text-xs text-muted">
        Uses model quota only after confirmation.
        No application is submitted.
      </p>

      {job && (
        <p role="status" className="text-sm">
          <Link href={`/jobs/${job.id}`}>
            View evaluation: {job.status}
          </Link>
        </p>
      )}

      {afterNum && !result && (
        <p className="text-sm text-muted">
          Comparing saved reports...
        </p>
      )}

      {result && (
        <div className="rounded-xl border border-border p-4">
          <h3 className="font-medium">Re-evaluation result</h3>

          <div className="mt-3 grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-muted">Previous match</p>
              <p className="text-2xl font-semibold">
                {result.before == null ? "Unavailable" : `${result.before}%`}
              </p>
            </div>

            <div>
              <p className="text-xs text-muted">Updated match</p>
              <p className="text-2xl font-semibold">
                {result.after == null ? "Unavailable" : `${result.after}%`}
              </p>
            </div>
          </div>

          {result.comparable && result.improvement != null && (
            <p className="mt-3 text-sm font-medium">
              {result.improvement > 0 ? "+" : ""}
              {result.improvement} percentage points
            </p>
          )}

          {result.message && (
            <p className="mt-3 text-sm text-muted">
              {result.message}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
