"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { AppliedDialog, type AppliedJob, type AppliedReport } from "@/components/applied-dialog";
import { recordApplication } from "@/lib/pipeline-status.mjs";

// "I applied" for a job that has no tracker row: one still in the inbox, or one
// found elsewhere. When the tracker already has it, the dialog stays open and
// points at that row instead of adding a second one.
export function RecordApplicationDialog({
  job,
  onRecorded,
  onClose,
}: {
  job: AppliedJob;
  onRecorded: (saved: { n: string; note: string }, job: AppliedJob) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ReactNode>(null);

  async function confirm(report: AppliedReport, details: AppliedJob) {
    setBusy(true);
    setProblem(null);
    try {
      const result = await recordApplication(details, report);
      if ("existing" in result) {
        const { n, company, role, status } = result.existing;
        setProblem(
          <>
            Already in your tracker:{" "}
            <Link href={`/pipeline/${n}`} className="font-medium text-brand hover:underline">
              #{n} {company} — {role}
            </Link>
            {status && ` (${status})`}. {/^applied$/i.test(status) ? "Nothing more to record." : "Open it and choose Applied there."} If yours is a
            different opening, add its team or job number to the title.
          </>,
        );
      } else {
        onRecorded(result, details);
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Could not record this. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppliedDialog
      label="For a job you applied to on the employer's own site."
      job={job}
      busy={busy}
      problem={problem}
      onConfirm={confirm}
      onCancel={onClose}
    />
  );
}
