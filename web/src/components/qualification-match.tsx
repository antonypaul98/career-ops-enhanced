import { QualificationReevaluate } from "@/components/qualification-reevaluate";
import { postingIdentity } from "@/lib/qualification-comparison.mjs";
import { reportDigest } from "@/lib/qualification-evidence.mjs";
import { QualificationQuestion } from "@/components/qualification-question";
import { matchFromReport } from "@/lib/qualification-match.mjs";

export function QualificationMatch({
  report,
  reportId,
  reportNumber,
}: {
  report: string;
  reportId: string;
  reportNumber: string | null;
}) {
  const result = matchFromReport(report);
  const posting = postingIdentity(report);

  if (!result) {
    return (
      <section className="mt-5 rounded-xl border border-border p-5">
        <h2 className="font-semibold">Qualification match</h2>
        <p className="mt-2 text-sm text-muted">
          Not scored. Requirement-level evaluation data is unavailable.
        </p>
      </section>
    );
  }

  return (
    <section className="mt-5 rounded-xl border border-border p-5">
      <h2 className="font-semibold">Qualification match</h2>

      <p className="mt-2 text-4xl font-semibold tabular-nums">
        {result.percentage}%
      </p>

      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-surface"
        role="progressbar"
        aria-label="Qualification coverage"
        aria-valuenow={result.percentage}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full bg-emerald-500"
          style={{ width: `${result.percentage}%` }}
        />
      </div>

      <p className="mt-3 text-sm text-muted">
        {result.matched} matched · {result.partial} partial ·{" "}
        {result.missing} missing
      </p>

      <p className="mt-2 text-xs text-muted">
        Coverage of evaluated requirements, not hiring probability.
        Eligibility restrictions are assessed separately.
      </p>

      <h3 className="mt-5 font-medium">
        Requirements to improve
      </h3>

      {result.gaps.length === 0 ? (
        <p className="mt-2 text-sm text-muted">
          No gaps identified among the evaluated requirements.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {result.gaps.map((gap) => (
            <li
              key={gap.requirement}
              className="rounded-lg border border-border p-3"
            >
              <p className="text-sm font-medium">
                {gap.requirement}
              </p>
              <p className="mt-1 text-xs text-muted">
                {gap.importance} priority · {gap.match}
              </p>
              <QualificationQuestion requirement={gap.requirement} reportId={reportId} digest={reportDigest(report)} />
            </li>
          ))}
        </ul>
      )}

      {reportNumber && posting?.url.startsWith("https://") && (
        <QualificationReevaluate
          reportId={reportId}
          reportNumber={reportNumber}
          postingUrl={posting.url}
          digest={reportDigest(report)}
        />
      )}
    </section>
  );
}
