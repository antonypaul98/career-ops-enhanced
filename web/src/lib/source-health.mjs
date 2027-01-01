// Reads what past scans recorded about each job source, for the Portals page:
// data/source-health.json (full sweep) and data/portal-health.tsv (portals.yml).
// Never contacts a job board.
import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";

const read = (file) => {
  try { return fs.readFileSync(file, "utf8"); } catch { return ""; }
};
const record = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const count = (value) => Math.max(0, Math.trunc(Number(value)) || 0);
const date = (value) => (typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null);
const REASON = {
  slug_gone: "page not found", network: "no connection", auth: "access refused",
  server: "site error", unverified_zero: "no usable answer",
};

function parse(text, load) {
  try { return record(load(text)); } catch { return {}; }
}

/** Latest recorded answer per employer, oldest row first as scan.mjs appends them. */
function portalRows(tsv, configured) {
  const byName = new Map();
  for (const line of tsv.split(/\r?\n/).slice(1)) {
    const [at, name, status] = line.split("\t");
    if (!date(at) || !status || !configured.has(name)) continue;
    const ok = status === "reachable" || status === "empty";
    const before = byName.get(name);
    byName.set(name, {
      name, lastRunAt: at, lastReadAt: ok ? at : before?.lastReadAt ?? null,
      failures: ok ? 0 : (before?.failures ?? 0) + 1, reason: ok ? null : REASON[status] ?? "error",
    });
  }
  return [...byName.values()];
}

const worstFirst = (a, b) => b.failures - a.failures || a.name.localeCompare(b.name);

export function readSourceHealth(root) {
  const saved = parse(read(path.join(root, "data", "source-health.json")), JSON.parse);
  const usable = saved.version === 1 ? saved : {};
  const sources = Object.entries(record(usable.sources)).map(([id, row]) => ({
    id, lastRunAt: date(row?.lastRunAt), lastReadAt: date(row?.lastReadAt), failedRuns: count(row?.failedRuns),
    read: count(row?.read), failed: count(row?.failed), jobs: count(row?.jobs), matched: count(row?.matched),
  })).filter((row) => row.lastRunAt);
  const employers = Object.values(record(usable.employers))
    .filter((row) => typeof row?.name === "string" && date(row.lastRunAt))
    .map((row) => ({ name: row.name, source: String(row.source ?? ""), lastRunAt: row.lastRunAt, lastReadAt: date(row.lastReadAt), failures: count(row.failures), reason: null }));

  const config = parse(read(path.join(root, "portals.yml")), yaml.load);
  const configured = new Set([config.tracked_companies, config.job_boards].flatMap((list) => (Array.isArray(list) ? list : []))
    .filter((row) => row?.enabled !== false && typeof row?.name === "string").map((row) => row.name));
  const portals = portalRows(read(path.join(root, "data", "portal-health.tsv")), configured);

  const silent = (rows) => rows.filter((row) => row.failures > 0).sort(worstFirst);
  return {
    sources,
    employers: { checked: employers.length, silent: silent(employers) },
    portals: { checked: portals.length, silent: silent(portals) },
  };
}
