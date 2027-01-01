/**
 * source-health.mjs — what each job source, and each reviewed employer on it,
 * last answered. Written by scan-ats-full.mjs after every saved sweep and read by
 * the dashboard's Portals page (web/src/lib/source-health.mjs).
 *
 * Counts only: no posting, title or filter is stored.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renameSyncWithRetry } from '../tracker-utils.mjs';

const record = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

export function loadSourceHealth(file) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data?.version === 1) return { version: 1, sources: record(data.sources), employers: record(data.employers) };
  } catch { /* absent or damaged: history restarts, the scan is unaffected */ }
  return { version: 1, sources: {}, employers: {} };
}

/**
 * Fold one run into the history.
 * @param run Per source: boards `read` and `failed`, `jobs` listed, roles `matched`,
 *   and `employers`, a Map of reviewed employer name -> jobs listed, null when it
 *   did not answer. `reviewed` holds every name still on the reviewed list, so a
 *   row that was removed or renamed stops being reported.
 */
export function foldSourceHealth(previous, run, at) {
  const sources = { ...previous.sources };
  const employers = { ...previous.employers };
  for (const [source, seen] of Object.entries(run)) {
    if (seen.read + seen.failed > 0) {
      const before = record(sources[source]);
      sources[source] = {
        lastRunAt: at,
        lastReadAt: seen.read > 0 ? at : before.lastReadAt ?? null,
        failedRuns: seen.read > 0 ? 0 : (Number(before.failedRuns) || 0) + 1,
        read: seen.read, failed: seen.failed, jobs: seen.jobs, matched: seen.matched,
      };
    }
    const listed = new Set((seen.reviewed || []).map((name) => `${source}:${name}`));
    for (const key of Object.keys(employers)) {
      if (key.startsWith(`${source}:`) && !listed.has(key)) delete employers[key];
    }
    for (const [name, jobs] of seen.employers || []) {
      const key = `${source}:${name}`;
      const before = record(employers[key]);
      employers[key] = jobs === null
        ? { name, source, lastRunAt: at, lastReadAt: before.lastReadAt ?? null, jobs: before.jobs ?? null, failures: (Number(before.failures) || 0) + 1 }
        : { name, source, lastRunAt: at, lastReadAt: at, jobs, failures: 0 };
    }
  }
  return { version: 1, sources, employers };
}

export function saveSourceHealth(file, run, now = new Date()) {
  const data = foldSourceHealth(loadSourceHealth(file), run, now.toISOString());
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data), 'utf8');
  renameSyncWithRetry(tmp, file);
}
