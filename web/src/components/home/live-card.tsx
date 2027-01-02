import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CompanyLogo } from "@/components/company-logo";
import { companyPresentation } from "@/lib/company-presentation.mjs";
import { liveStage } from "@/lib/home/today-queue.mjs";
import type { Application } from "@/lib/career-ops";

// What to do next at each stage. Both are core modes that run in the user's own
// AI tool; offer-prep explains a contract and never says whether to sign.
const NEXT_STEP = {
  OFFER: { badge: "Offer", before: "Before you answer, read the letter with", command: "/career-ops offer-prep" },
  INTERVIEW: { badge: "Interview", before: "Prepare in your AI tool with", command: "/career-ops interview-prep" },
} as const;

export function LiveCard({ app }: { app: Application }) {
  const stage = liveStage(app.status);
  if (!stage) return null;
  const step = NEXT_STEP[stage];
  const company = companyPresentation(app);
  return (
    <Link
      href={`/pipeline/${app.n}`}
      className="group flex min-w-0 flex-col gap-2.5 rounded-xl border border-brand/30 bg-surface/40 p-3.5 transition hover:border-brand/60"
    >
      <span className="flex items-start gap-2.5">
        <CompanyLogo name={company.logoName} size={24} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{company.label}</span>
          <span className="block truncate text-[13px] text-muted">{app.role}</span>
        </span>
        <span className="shrink-0 rounded-md bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          {step.badge}
        </span>
      </span>
      <span className="flex items-end justify-between gap-2 text-xs text-muted">
        <span>
          {step.before} <code className="whitespace-nowrap font-mono text-foreground">{step.command}</code>
        </span>
        <ArrowRight aria-hidden="true" className="size-3.5 shrink-0 text-faint transition group-hover:text-brand" />
      </span>
    </Link>
  );
}
