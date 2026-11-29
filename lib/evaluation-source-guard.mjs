import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { looksLikeTsvHeaderRow } from '../tracker-parse.mjs';

export const EVALUATION_SOURCE_COLUMN = 'evaluation_sources';
export const EVALUATION_SOURCE_ERROR = 'EVALUATION_SOURCES_CHANGED';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function invalid() {
  return Object.assign(new Error('Evaluation source evidence changed or is unreadable; run the evaluation again.'),
    { code: EVALUATION_SOURCE_ERROR });
}

function contained(root, file) {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

/** Load only explicitly guarded additions. Legacy CLI additions stay unchanged.
 * The returned synchronous check runs under the tracker lock immediately before
 * its atomic write. Sidecars contain source hashes/identities, never source text.
 */
export async function loadEvaluationSourceGuards(root, additionsDir, files) {
  const guards = [];
  try {
    const canonicalRoot = realpathSync(root);
    for (const name of files) {
      const additionPath = path.join(additionsDir, name);
      const addition = readFileSync(additionPath, 'utf8');
      const lines = addition.split(/\r?\n/).filter(line => line.trim());
      const headers = lines[0]?.split('\t').map(cell => cell.trim().toLowerCase()) ?? [];
      if (!looksLikeTsvHeaderRow(headers)) continue;
      const column = headers.indexOf(EVALUATION_SOURCE_COLUMN);
      if (column < 0) continue;
      if (headers.lastIndexOf(EVALUATION_SOURCE_COLUMN) !== column || lines.length !== 2 ||
          lines[1].split('\t')[column] !== 'v1') throw invalid();
      const guardPath = additionPath + '.sources.json';
      const stat = lstatSync(guardPath);
      if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw invalid();
      const guardBytes = readFileSync(guardPath);
      const guard = JSON.parse(guardBytes);
      const snapshot = guard.snapshot;
      if (guard.version !== 1 || guard.addition_sha256 !== hash(addition) ||
          !snapshot || typeof snapshot.root !== 'string' || realpathSync(snapshot.root) !== canonicalRoot ||
          !Array.isArray(snapshot.entries) || !snapshot.entries.length) throw invalid();
      for (const entry of snapshot.entries) {
        if (typeof entry.path !== 'string' || !entry.path || path.isAbsolute(entry.path) ||
            !contained(path.resolve(snapshot.root), path.resolve(snapshot.root, entry.path))) throw invalid();
      }
      // Lazy loading preserves legacy standalone core installs without web/.
      const { assertEvaluationSourcesCurrent } = await import('../web/src/lib/evaluation-source-snapshot.mjs');
      guards.push(() => {
        if (hash(readFileSync(additionPath)) !== guard.addition_sha256 ||
            hash(readFileSync(guardPath)) !== hash(guardBytes)) throw invalid();
        assertEvaluationSourcesCurrent(snapshot);
      });
    }
  } catch {
    throw invalid();
  }
  return () => {
    try { for (const check of guards) check(); } catch { throw invalid(); }
  };
}
