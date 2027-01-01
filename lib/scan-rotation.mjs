/**
 * scan-rotation.mjs — lets successive capped ATS sweeps walk a whole company
 * directory instead of re-reading its first N entries every time.
 *
 * A position belongs to one scope (a saved scan) and one source. It records the
 * upcoming company keys rather than a bare offset, because the directories are
 * re-downloaded daily and an offset would drift as companies come and go.
 *
 * Nothing here advances a position past a company that was never heard from:
 * an interrupted run advances only over its finished prefix, boards that gave
 * no answer are queued for the next run, and a run in which most boards gave no
 * answer does not move at all.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renameSyncWithRetry } from '../tracker-utils.mjs';

const ANCHORS = 20;
// A stretch of companies can be genuinely unreachable for good. Hold a bounded
// number of times so it can never stall the walk.
export const MAX_HOLDS = 2;
// Positions of deleted saved scans are dropped oldest-first.
const MAX_SCOPES = 50;

export const ROTATION_SCOPE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** A 4xx other than a timeout or throttle is a real answer about the board. */
export function boardAnswered(err) {
  const status = Number(err?.status);
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

const strings = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);

function startIndex(keys, position) {
  const index = new Map(keys.map((key, i) => [key, i]));
  for (const key of strings(position?.upcoming)) if (index.has(key)) return index.get(key);
  const next = Number(position?.next);
  return Number.isInteger(next) && next >= 0 && next < keys.length ? next : 0;
}

/**
 * Choose which companies this run visits: those queued from last time, then the
 * next `limit` companies, wrapping at the end and never visiting one twice.
 * Retired boards are passed over without using up the limit.
 */
export function planRotation({ keys, position, limit, isRetired = () => false }) {
  const start = startIndex(keys, position);
  const window = [];
  for (let step = 0, live = 0; step < keys.length && live < limit; step++) {
    const i = (start + step) % keys.length;
    window.push(i);
    if (!isRetired(i)) live++;
  }
  const inWindow = new Set(window);
  const retryKeys = new Set(strings(position?.retry));
  const retry = [];
  keys.forEach((key, i) => { if (retryKeys.delete(key) && !inWindow.has(i)) retry.push(i); });
  return { start, retryCount: retry.length, order: [...retry, ...window] };
}

/**
 * The position after a run that finished the first `completed` companies of the
 * plan. `unanswered` and `retired` hold offsets into `plan.order`.
 */
export function advanceRotation({ keys, plan, position, completed, unanswered = new Set(), retired = new Set() }) {
  const before = (set) => [...set].filter((offset) => offset < completed);
  const attempted = completed - before(retired).length;
  const silent = before(unanswered);
  const holds = Number(position?.holds) || 0;
  const windowDone = Math.max(0, completed - plan.retryCount);
  const hold = silent.length * 2 > attempted && holds < MAX_HOLDS;
  const next = hold || !keys.length ? plan.start : (plan.start + windowDone) % keys.length;
  const key = (offset) => keys[plan.order[offset]];
  const unfinishedRetries = plan.order.slice(hold ? 0 : completed, plan.retryCount).map((i) => keys[i]);
  return {
    next,
    upcoming: keys.length ? Array.from({ length: Math.min(ANCHORS, keys.length) }, (_, i) => keys[(next + i) % keys.length]) : [],
    // One further try each; a board that stays silent waits for the next lap.
    retry: [...unfinishedRetries, ...(hold ? [] : silent.filter((offset) => offset >= plan.retryCount).map(key))],
    holds: hold ? holds + 1 : 0,
    total: keys.length,
  };
}

function readAll(file) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data?.version === 1 && data.scopes && typeof data.scopes === 'object' && !Array.isArray(data.scopes)) return data;
  } catch { /* absent or damaged: start from the top, which skips nothing */ }
  return { version: 1, scopes: {} };
}

export function loadRotation(file, scope) {
  const sources = existsSync(file) ? readAll(file).scopes[scope]?.sources : null;
  return sources && typeof sources === 'object' ? sources : {};
}

export function saveRotation(file, scope, sources, now = new Date()) {
  const data = readAll(file);
  data.scopes[scope] = { updatedAt: now.toISOString(), sources: { ...data.scopes[scope]?.sources, ...sources } };
  const newest = Object.entries(data.scopes)
    .sort(([, a], [, b]) => String(b?.updatedAt).localeCompare(String(a?.updatedAt)))
    .slice(0, MAX_SCOPES);
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: 1, scopes: Object.fromEntries(newest) }), 'utf8');
  renameSyncWithRetry(tmp, file);
}
