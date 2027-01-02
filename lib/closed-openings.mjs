/**
 * closed-openings.mjs — which jobs waiting in the inbox the employer no longer lists.
 *
 * Greenhouse, Lever and Ashby return an employer's whole board in one answer, so a
 * saved job missing from that answer has been taken down. Workday pages its list, so
 * there each saved job is asked for by its own public record instead, and so is a
 * SmartRecruiters job, whose record says whether it is active. Other sources that page
 * (iCIMS, BambooHR, ...) are left alone: a job missing there may only be on a page that
 * was not read.
 *
 * Nothing is removed from data/pipeline.md. The result is a note in
 * data/closed-openings.json that the dashboard's inbox reads, and a job that is
 * listed again loses it.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { checkLivenessViaApi, resolveAtsApi } from '../liveness-api.mjs';
import { renameSyncWithRetry } from '../tracker-utils.mjs';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SINGLE_HOST = { 'jobs.lever.co': 'lever', 'jobs.ashbyhq.com': 'ashby' };
/** Sources whose saved jobs are asked for one by one, never looked up in a list. */
export const ASKED_ONE_BY_ONE = ['workday', 'smartrecruiters'];
const GREENHOUSE_HOST = /^(?:job-)?boards(?:\.eu)?\.greenhouse\.io$/;
const record = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const fold = (value) => String(value ?? '').trim().toLowerCase();

/**
 * @returns {{source: string, board: string|null, host: string, id: string}|null}
 * `board` is null for a Greenhouse job on the employer's own site (?gh_jid=...). A
 * Workday or SmartRecruiters job is its own board: it is looked up alone.
 */
export function openingRef(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  const host = url.hostname.toLowerCase();
  const [board, second, third] = url.pathname.split('/').filter(Boolean);
  if (Object.hasOwn(SINGLE_HOST, host)) {
    return UUID.test(second ?? '') ? { source: SINGLE_HOST[host], board: fold(board), host, id: second.toLowerCase() } : null;
  }
  if (GREENHOUSE_HOST.test(host)) {
    return second === 'jobs' && /^\d+$/.test(third ?? '') ? { source: 'greenhouse', board: fold(board), host, id: third } : null;
  }
  const api = resolveAtsApi(raw);
  if (api?.ats === 'smartrecruiters') return { source: 'smartrecruiters', board: fold(raw), host, id: raw };
  if (api?.ats === 'workday') {
    // Without the trailing requisition (".../apply", say) the record asked for would
    // be another one, and its absence would prove nothing.
    return /_[a-z0-9-]*\d[a-z0-9-]*$/i.test(api.parts.jobPath) ? { source: 'workday', board: fold(raw), host, id: raw } : null;
  }
  const id = url.searchParams.get('gh_jid');
  return /^\d+$/.test(id ?? '') ? { source: 'greenhouse', board: null, host, id } : null;
}

/**
 * Whether one saved job is still published: true, false, or null when unknown.
 * SmartRecruiters counts only when the record itself says active or not. Workday's "not
 * found" is also what a renamed or moved site answers for every job, so it counts only
 * while `siteAnswers(siteUrl)` finds other jobs there.
 */
export async function openingListed(url, siteAnswers) {
  const verdict = await checkLivenessViaApi(url);
  if (verdict?.result === 'active') return true;
  if (verdict?.result !== 'expired') return null;
  const { ats, parts } = resolveAtsApi(url);
  if (ats !== 'workday') return false;
  const { tenant, shard, site } = parts;
  return await siteAnswers(`https://${tenant}.${shard}.myworkdayjobs.com/${site}`) ? false : null;
}

/** Unfinished `- [ ] url | company | role` rows that can be checked. */
export function pendingOpenings(pipelineText) {
  const rows = new Map();
  for (const line of String(pipelineText).split(/\r?\n/)) {
    const [, url, company] = line.match(/^\s*-\s*\[ \]\s*(https?:\/\/[^\s|]+)\s*\|([^|]*)/) || [];
    const ref = url && openingRef(url);
    if (ref) rows.set(url, { url, company: fold(company), ref });
  }
  return [...rows.values()];
}

export function loadClosedOpenings(file) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data?.version === 1) return { version: 1, boards: record(data.boards), gone: record(data.gone) };
  } catch { /* absent or damaged: every job counts as listed until a board says otherwise */ }
  return { version: 1, boards: {}, gone: {} };
}

export function createClosedCheck(pending, previous = { boards: {}, gone: {} }) {
  const tried = new Set();
  const listed = new Set();
  const gone = new Set();
  const key = (source, board) => `${source}:${fold(board)}`;
  return {
    /** Compare the saved jobs of one employer with the complete board just read. */
    read(source, board, company, jobs) {
      tried.add(key(source, board));
      const refs = jobs.map((job) => openingRef(job.url));
      // An empty board is also what a closed account or an outage looks like, and a
      // link of unknown shape could be the saved job itself: neither proves anything.
      if (!refs.length || refs.some((ref) => ref?.source !== source)) return;
      const ids = new Set(refs.map((ref) => ref.id));
      const ownHosts = new Set(refs.filter((ref) => !ref.board).map((ref) => ref.host));
      for (const { url, company: savedFor, ref } of pending) {
        if (ref.source !== source) continue;
        // One careers site can show several boards, so there the employer must match too.
        if (ref.board ? ref.board !== fold(board) : !(ownHosts.has(ref.host) && savedFor === fold(company))) continue;
        (ids.has(ref.id) ? listed : gone).add(url);
      }
    },
    /** The answer for one saved job that was asked for by its own link. */
    posting(url, isListed) {
      const row = pending.find((entry) => entry.url === url);
      if (!row) return;
      tried.add(key(row.ref.source, row.ref.board));
      if (isListed !== null) (isListed ? listed : gone).add(url);
    },
    /** Boards of saved jobs this run has not read, the longest unchecked first. */
    unread(sources, limit) {
      const boards = new Map();
      for (const { ref } of pending) {
        if (!ref.board || !sources.includes(ref.source)) continue;
        const id = key(ref.source, ref.board);
        if (!tried.has(id)) boards.set(id, { source: ref.source, board: ref.board, id: ref.id, at: String(previous.boards[id] ?? '') });
      }
      return [...boards.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(0, limit);
    },
    /** A board that did not answer waits its turn like the others. */
    failed(source, board) { tried.add(key(source, board)); },
    result(at) {
      const saved = new Set(pending.map((row) => row.url));
      const known = new Set(pending.filter((row) => row.ref.board).map((row) => key(row.ref.source, row.ref.board)));
      const keep = (entries, allowed) => entries.filter(([name]) => allowed.has(name));
      const isGone = (url) => gone.has(url) && !listed.has(url);
      return {
        checked: new Set([...listed, ...gone]).size,
        newlyGone: [...gone].filter((url) => isGone(url) && !previous.gone[url]).length,
        state: {
          version: 1,
          boards: Object.fromEntries(keep([...Object.entries(previous.boards), ...[...tried].map((id) => [id, at])], known)),
          gone: Object.fromEntries([
            ...[...gone].filter(isGone).map((url) => [url, at]),
            // Last, so the day a job was first missed is kept.
            ...keep(Object.entries(previous.gone), saved).filter(([url]) => !listed.has(url)),
          ]),
        },
      };
    },
  };
}

export function saveClosedOpenings(file, state) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(state), 'utf8');
  renameSyncWithRetry(tmp, file);
}
