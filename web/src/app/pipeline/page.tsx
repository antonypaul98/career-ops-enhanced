import { Suspense } from "react";
import { pipelineSummary, readReport } from "@/lib/career-ops";
import { matchFromReport } from "@/lib/qualification-match.mjs";
import { PipelineView } from "@/components/pipeline-view";

export const dynamic = "force-dynamic"; // always read fresh local files

export default function PipelinePage() {
  const { inbox, applications } = pipelineSummary();

  const qualificationScores = Object.fromEntries(
    applications.map(app => {
      const report = readReport(app.n);
      const match = report
        ? matchFromReport(report.content)
        : null;

      return [app.n, match?.percentage ?? null];
    })
  );
  return (
    <Suspense>
      <PipelineView applications={applications} inbox={inbox} qualificationScores={qualificationScores} />
    </Suspense>
  );
}
