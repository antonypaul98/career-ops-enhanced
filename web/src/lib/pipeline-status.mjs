/** Stable across status changes, sorting and filtering; not just a row position.
 * @param {{n: string, company: string, role: string, date: string, report: string}} row
 */
export function applicationKey(row) {
  return JSON.stringify([row.n, row.company, row.role, row.date, row.report]);
}

/** Replay only a confirmed save while the refreshed server snapshot is pending.
 * A reused tracker number must not inherit another application's status.
 * @template {{n: string, company: string, role: string, date: string, report: string, status: string}} T
 * @param {T[]} rows
 * @param {{key: string, status: string}} saved
 * @returns {T[]}
 */
export function applySavedStatus(rows, saved) {
  return rows.map((row) => applicationKey(row) === saved.key ? { ...row, status: saved.status } : row);
}

/** The existing status endpoint is the only writer. A 200 alone is not a save.
 * @param {string} n
 * @param {string} current
 * @param {string} next
 * @param {typeof fetch} [request]
 * @param {{on: string, proof: string}} [applied]  the user's own report, only for Applied
 * @returns {Promise<string | null>}
 */
export async function saveStatus(n, current, next, request = fetch, applied) {
  if (next === current) return null;
  const response = await request("/api/status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ n, status: next, ...(applied ? { applied } : {}) }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof result?.error === "string" ? result.error : "Could not save status. Please try again.");
  }
  // Inputs come from the canonical dropdown; the endpoint echoes that label.
  if (result?.ok !== true || result.status !== next) {
    throw new Error("Could not confirm the saved status. Refresh before trying again.");
  }
  return result.status;
}

/** Record an application for a job that has no tracker row yet.
 * A 200 alone is not a save: the answer has to name the row.
 * @param {{company: string, role: string, url: string}} job
 * @param {{on: string, proof: string}} applied
 * @param {typeof fetch} [request]
 * @returns {Promise<{n: string, note: string} | {existing: {n: string, company: string, role: string, status: string}}>}
 */
export async function recordApplication(job, applied, request = fetch) {
  const response = await request("/api/applied", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ job, applied }),
  });
  const result = await response.json().catch(() => null);
  if (response.status === 409 && result?.code === "already-tracked" && result.existing?.n) return { existing: result.existing };
  if (!response.ok) throw new Error(typeof result?.error === "string" ? result.error : "Could not record this. Please try again.");
  if (result?.ok !== true || !/^\d+$/.test(String(result.n))) {
    throw new Error("Could not confirm that this was recorded. Refresh before trying again.");
  }
  const missed = [
    result.inboxCleared === false && "It is still listed in your inbox: skip it there.",
    result.linkSaved === false && "The job link could not be saved.",
  ].filter(Boolean);
  return { n: String(result.n), note: missed.join(" ") };
}
