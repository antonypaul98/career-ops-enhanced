import { ATS_LABEL } from "@/lib/explore";
import type { readSourceHealth } from "@/lib/source-health.mjs";

type Health = ReturnType<typeof readSourceHealth>;
type Silent = Health["employers"]["silent"][number];

const label = (id: string) => (ATS_LABEL as Record<string, string>)[id] ?? id;
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "never");
const times = (n: number) => (n === 1 ? "last scan" : `last ${n} scans`);

/** What past scans recorded, so a source that went quiet is visible without probing it. */
export function SourceHealth({ health }: { health: Health }) {
  const { sources, employers, portals } = health;
  return (
    <section aria-labelledby="source-health-title" className="mb-8">
      <h2 id="source-health-title" className="text-base font-semibold text-foreground">Results from your last scans</h2>
      {!sources.length && !portals.checked && (
        <p className="mt-2 rounded-xl border border-dashed border-border bg-surface/30 p-4 text-sm text-muted">
          Nothing recorded yet. This fills in after the next scheduled scan.
        </p>
      )}
      {sources.length > 0 && (
        <>
          <div className="mt-3 overflow-x-auto rounded-2xl border border-border bg-surface/40">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-faint">
                <tr>
                  {["Source", "Last answered", "Companies read", "Not read", "Jobs seen", "Matched"].map((heading, i) => (
                    <th key={heading} scope="col" className={`px-4 py-2 font-medium ${i > 1 ? "text-right" : ""}`}>{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sources.map((row) => (
                  <tr key={row.id}>
                    <th scope="row" className="px-4 py-2 font-medium">{label(row.id)}</th>
                    <td className="px-4 py-2 text-muted">
                      <span className="whitespace-nowrap">{day(row.lastReadAt)}</span>
                      {row.failedRuns > 0 && <span className="text-red-700 dark:text-red-400"> · nothing answered in the {times(row.failedRuns)}</span>}
                    </td>
                    {[row.read, row.failed, row.jobs, row.matched].map((n, i) => (
                      <td key={i} className="px-4 py-2 text-right tabular-nums">{n.toLocaleString("en-US")}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-faint">
            Counts are from each source&apos;s latest scheduled scan. Some unread companies are normal: the public lists include closed boards.
          </p>
        </>
      )}
      <SilentList title="Well-known US employers" checked={employers.checked} rows={employers.silent} />
      <SilentList title="Your portals.yml employers" checked={portals.checked} rows={portals.silent} />
    </section>
  );
}

function SilentList({ title, checked, rows }: { title: string; checked: number; rows: Array<Silent & { source?: string }> }) {
  if (!checked) return null;
  return (
    <div className="mt-4">
      <h3 className="text-sm font-medium text-foreground">
        {title}: {checked - rows.length} of {checked} answered
      </h3>
      {rows.length > 0 && (
        <ul className="mt-2 divide-y divide-border rounded-2xl border border-border bg-surface/40 text-sm">
          {rows.map((row) => (
            <li key={`${row.source ?? ""}:${row.name}`} className="flex flex-wrap items-baseline gap-x-3 px-4 py-2">
              <span className="font-medium">{row.name}</span>
              {row.source && <span className="text-xs text-faint">{label(row.source)}</span>}
              <span className="text-xs text-muted sm:ml-auto">
                No answer in the {times(row.failures)}{row.reason ? ` (${row.reason})` : ""} · last answered {day(row.lastReadAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
