"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { X, FileText, Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { CompanyLogo } from "@/components/company-logo";
import { scoreNum, scoreTone } from "@/lib/format";
import { companyPresentation } from "@/lib/company-presentation.mjs";
import { saveStatus } from "@/lib/pipeline-status.mjs";
import type { Application } from "@/lib/career-ops";

// Awaiting-decision row: a scored role with no terminal status. Primary action
// opens the report (PDF + Apply live there). Skip records Discarded; Applied requires the evidenced lifecycle workflow.
export function DecisionCard({ app }: { app: Application }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"" | "Discarded">("");
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState("");
  const score = scoreNum(app.score);
  const tone = scoreTone(app.score);
  const company = companyPresentation(app);

  const setStatus = async (status: "Discarded") => {
    setBusy(status);
    setError("");
    try {
      // Throws unless the save is confirmed: a refused skip must not hide the role.
      await saveStatus(app.n, app.status, status);
      setDone(status);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not skip this role. Please try again.");
    } finally {
      setBusy("");
    }
  };

  if (done) return null;

  return (
    <div className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-surface/40 p-3.5 transition hover:border-brand/30">
      <div className="flex items-start gap-2.5">
        <CompanyLogo name={company.logoName} size={24} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">{company.label}</p>
          <p className="truncate text-[13px] text-muted">{app.role}</p>
        </div>
        {Number.isFinite(score) && score > 0 && (
          <span
            className={cn(
              "shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums",
              tone === "good" ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : tone === "warn" ? "bg-amber-500/10 text-amber-600 dark:text-amber-400" : "bg-surface-hover text-muted",
            )}
          >
            {app.score}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        {/* Primary is the report (PDF + Apply live there). Marking Applied from
            Today skipped that path and wrote a status with no application. */}
        <Link
          href={`/pipeline/${app.n}`}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-brand-soft px-2.5 py-1.5 text-xs font-medium text-brand-text transition hover:bg-brand/15 max-sm:min-h-[44px]"
        >
          <FileText className="size-3.5" /> Review
        </Link>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => setStatus("Discarded")}
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted transition hover:text-foreground disabled:opacity-60 max-sm:min-h-[44px] max-sm:px-4"
        >
          {busy === "Discarded" ? <Loader2 className="size-3.5 animate-spin" /> : <X className="size-3.5" />} Skip
        </button>
        <Link href="/approvals" className="text-xs text-muted hover:text-foreground">
          Approval Center
        </Link>
      </div>
      {error && <p role="alert" className="text-xs text-red-600">Not skipped. {error}</p>}
    </div>
  );
}
