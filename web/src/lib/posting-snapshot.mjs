// Backend-only retrieval: no candidate data, cookies, authorization, redirects,
// proxies or model-selected URLs. DNS is checked at the actual socket lookup.
import https from 'node:https';
import dns from 'node:dns';
import { isIP } from 'node:net';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveCodeRoot } from './core/code-root.mjs';

// Match the existing runtime engine boundary; Turbopack's web-only root must
// not bundle or copy a user data checkout. Reuse core code without duplicating it.
export const postingCore = name => import(/* turbopackIgnore: true */
  pathToFileURL(path.join(resolveCodeRoot(process.cwd()), name)).href);

const failure = () => new Error('Posting retrieval failed safely. A public HTTPS posting with one complete, live JobPosting record is required; no model was started.');
export function postingUrl(value) {
  const url = new URL(value);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
      (url.port && url.port !== '443') || !host.includes('.') || host.endsWith('.') ||
      host === 'localhost' || host.endsWith('.localhost') || isIP(host)) throw failure();
  return url;
}

export async function publicLookup(host, options, callback, lookup = dns.lookup) {
  let isBlockedAddress;
  try { ({ isBlockedAddress } = await postingCore('providers/_ip-guard.mjs')); }
  catch { callback(failure()); return; }
  lookup(host, { ...options, all: true }, (error, records) => {
    if (error || !records?.length || records.some(record => isBlockedAddress(record.address)))
      return callback(failure());
    if (options.all) callback(null, records);
    else callback(null, records[0].address, records[0].family);
  });
}

export function retrievePosting(url, { signal, timeoutMs = 15_000, maxBytes = 1_000_000, request = https.request, jsonOnly = false } = {}) {
  const target = postingUrl(url);
  signal?.throwIfAborted();
  const allowedType = jsonOnly ? /^application\/json(?:;|$)/i : /^(text\/html|application\/ld\+json)(?:;|$)/i;
  return new Promise((resolve, reject) => {
    let bytes = 0, done = false, response, timer;
    const chunks = [];
    const finish = (error, body) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (error) { response?.destroy(); req.destroy(); reject(failure()); }
      else resolve(body);
    };
    const abort = () => finish(failure());
    const req = request(target, {
      method: 'GET', agent: false, lookup: publicLookup,
      headers: { accept: jsonOnly ? 'application/json' : 'text/html,application/ld+json', 'accept-encoding': 'identity' },
    }, res => {
      response = res;
      if (res.statusCode !== 200 || !allowedType.test(res.headers['content-type'] || '') ||
          !['', 'identity'].includes(res.headers['content-encoding'] || '')) return finish(failure());
      res.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > maxBytes) finish(failure()); else chunks.push(Buffer.from(chunk));
      });
      res.on('error', abort);
      res.on('aborted', abort);
      res.on('end', () => finish(null, Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', abort);
    timer = setTimeout(abort, timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort(); else req.end();
  });
}

const text = value => typeof value === 'string' ? value.trim() : '';
const visibleText = (html, decodeEntities) =>
  decodeEntities(html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' '));


export function parsePosting(body, url, now = new Date()) {
  const source = postingUrl(url).href;
  const blocks = body.trim().startsWith('{') || body.trim().startsWith('[') ? [body]
    : [...body.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)].map(m => m[1]);
  const jobs = [];
  const visit = (value, depth = 0) => {
    if (depth > 20 || !value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(v => visit(v, depth + 1)); return; }
    if ([value['@type']].flat().includes('JobPosting')) jobs.push(value);
    else if (value['@graph']) visit(value['@graph'], depth + 1);
  };
  for (const block of blocks) { try { visit(JSON.parse(block)); } catch { /* no usable structured source */ } }
  if (jobs.length !== 1) throw failure();
  const job = jobs[0];
  const title = text(job.title), description = text(job.description);
  if (!title || !job.hiringOrganization?.name || description.length < 200 || description.length > 100_000 ||
      (job.url && postingUrl(job.url).href !== source) ||
      (job.validThrough && (!Number.isFinite(Date.parse(job.validThrough)) || Date.parse(job.validThrough) <= +now))) throw failure();
  // Preserve ALL structured fields so location/employment/work-auth evidence
  // cannot be lost by extracting only the prose. Unknown remains unknown.
  const jd = JSON.stringify({ ...job, description }, null, 2);
  return Object.freeze({ url: source, title, company: text(job.hiringOrganization.name), text: jd,
    verification: 'retrieved_structured_posting; eligibility and role-specific sponsorship not confirmed',
    sha256: createHash('sha256').update(jd).digest('hex') });
}

// A known Workday SPA can return a complete JSON-LD posting inside an empty
// HTML shell. Use its resolved same-origin per-job detail only to confirm it,
// never to override an explicit closed, challenge, login or listing signal.
async function confirmWorkdayShell(snapshot, options) {
  const source = postingUrl(snapshot.url);
  const { resolveAtsApi } = await postingCore('liveness-api.mjs');
  const resolved = resolveAtsApi(source.href);
  if (resolved?.ats !== 'workday' || postingUrl(resolved.apiUrl).origin !== source.origin) throw failure();
  const requisition = resolved.parts.jobPath.match(/_([a-z0-9-]+)$/i)?.[1];
  if (!requisition) throw failure();

  let info;
  try {
    const payload = await retrievePosting(resolved.apiUrl, { ...options, jsonOnly: true });
    info = JSON.parse(payload)?.jobPostingInfo;
  } catch {
    options?.signal?.throwIfAborted();
    throw failure();
  }
  const description = text(info?.jobDescription);
  if (info?.canApply !== true || text(info.jobReqId) !== requisition ||
      text(info.title) !== snapshot.title || !text(info.externalUrl) ||
      description.length < 200 || description.length > 100_000) throw failure();
  const external = postingUrl(info.externalUrl);
  const externalDetail = resolveAtsApi(external.href);
  if (external.origin !== source.origin || externalDetail?.ats !== 'workday' ||
      externalDetail.parts.site.toLowerCase() !== resolved.parts.site.toLowerCase() ||
      externalDetail.parts.jobPath !== resolved.parts.jobPath) throw failure();

  const { decodeEntities } = await postingCore('providers/_html-entities.mjs');
  const visible = visibleText(description, decodeEntities);
  if (visible.replace(/\s+/g, ' ').trim().length < 200) throw failure();
  // canApply can disagree with the returned content. The replacement JD must
  // pass the same closure/challenge checks as the public page before archiving.
  const { classifyLiveness } = await postingCore('liveness-core.mjs');
  const live = classifyLiveness({ status: 200, requestedUrl: source.href, finalUrl: source.href, bodyText: visible });
  // The detail-specific 200-character threshold above replaces the general
  // HTML-page length heuristic; all actual negative content signals still block.
  if ((live.result === 'expired' && live.code !== 'insufficient_content') ||
      ['bot_challenge', 'auth_wall'].includes(live.code)) throw failure();
  const jd = JSON.stringify({ ...JSON.parse(snapshot.text), description }, null, 2);
  return Object.freeze({ ...snapshot, text: jd,
    verification: 'workday_detail_verified; eligibility and role-specific sponsorship not confirmed',
    sha256: createHash('sha256').update(jd).digest('hex') });
}

export async function fetchPostingSnapshot(url, options) {
  const body = await retrievePosting(url, options);
  const snapshot = parsePosting(body, url);
  if (!body.trim().startsWith('{') && !body.trim().startsWith('[')) {
    const { classifyLiveness } = await postingCore('liveness-core.mjs');
    const { decodeEntities } = await postingCore('providers/_html-entities.mjs');
    const visible = visibleText(body, decodeEntities);
    const live = classifyLiveness({ status: 200, requestedUrl: url, finalUrl: url, bodyText: visible });
    if (live.code === 'insufficient_content' && !visible.trim()) {
      const verified = await confirmWorkdayShell(snapshot, options);
      options?.signal?.throwIfAborted();
      return verified;
    }
    if (live.result === 'expired' || ['bot_challenge', 'auth_wall'].includes(live.code)) throw failure();
  }
  options?.signal?.throwIfAborted();
  return snapshot;
}

export function assertPostingArchive(report, posting) {
  const sections = [...report.matchAll(/^## Job Description \(archived verbatim\)[ \t]*\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm)];
  if (sections.length !== 1 || sections[0][1].trim() !== posting.text)
    throw new Error('The report changed or omitted the backend-verified posting. Nothing was saved.');
}
