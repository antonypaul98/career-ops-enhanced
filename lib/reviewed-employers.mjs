/**
 * reviewed-employers.mjs — US employers whose own job board is checked on every
 * capped sweep, before the rotating or random slice of the public directory.
 *
 * The list (data-static/us-employers.json) holds facts about boards, never about
 * the user. Each row keeps the public job link that tied the board to the employer.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const REVIEWED_EMPLOYERS_PATH = fileURLToPath(new URL('../data-static/us-employers.json', import.meta.url));

export const boardId = (board) => String(board).toLowerCase();

/**
 * @returns {Record<string, Array<{name: string, board: string}>>} rows by source.
 * A missing or damaged list is no reason to lose the sweep itself.
 */
export function loadReviewedEmployers(file = REVIEWED_EMPLOYERS_PATH) {
  const bySource = {};
  let rows;
  try { rows = JSON.parse(readFileSync(file, 'utf8')).employers; } catch { return bySource; }
  for (const row of Array.isArray(rows) ? rows : []) {
    if (typeof row?.name !== 'string' || typeof row.ats !== 'string' || typeof row.board !== 'string') continue;
    (bySource[row.ats] ??= []).push({ name: row.name, board: row.board });
  }
  return bySource;
}

/**
 * Entries for one source. The employer's real name replaces the directory's
 * account name ("ghr" is Bank of America); `slug` keeps the account name, which
 * title_filter_overrides match on.
 */
export function reviewedEntries(rows, toEntry) {
  return (rows || []).flatMap(({ name, board }) => {
    const entry = toEntry(board);
    return entry ? [{ ...entry, slug: entry.name, name }] : [];
  });
}
