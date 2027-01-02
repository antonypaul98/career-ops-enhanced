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

// Diagnostics contain only local codes, never URLs, response bodies or native errors.
class PostingFailure extends Error {
  constructor(code = 'unverified', stage) {
    super(`Posting retrieval failed safely${stage ? ` [${stage}: ${code}]` : ''}. A public HTTPS posting with one complete, live JobPosting record is required; no model was started.`);
    this.code = code;
    this.stage = stage;
  }
}
const failure = (code, stage) => new PostingFailure(code, stage);
const stagedFailure = (error, stage) => failure(error instanceof PostingFailure ? error.code : 'unverified', stage);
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
  if (signal?.aborted) throw failure('cancelled');
  const allowedType = jsonOnly ? /^application\/json(?:;|$)/i : /^(text\/html|application\/ld\+json)(?:;|$)/i;
  return new Promise((resolve, reject) => {
    let bytes = 0, done = false, response, timer;
    const chunks = [];
    const finish = (error, body) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (error) { response?.destroy(); req.destroy(); reject(error instanceof PostingFailure ? error : failure('network_error')); }
      else resolve(body);
    };
    const abort = () => finish(failure('cancelled'));
    const networkError = () => finish(failure('network_error'));
    const req = request(target, {
      method: 'GET', agent: false, lookup: publicLookup,
      headers: { accept: jsonOnly ? 'application/json' : 'text/html,application/ld+json', 'accept-encoding': 'identity' },
    }, res => {
      response = res;
      if (res.statusCode !== 200) return finish(failure(res.statusCode === 429 ? 'rate_limited' : 'http_status'));
      if (!allowedType.test(res.headers['content-type'] || '') ||
          !['', 'identity'].includes(res.headers['content-encoding'] || '')) return finish(failure('invalid_response'));
      res.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > maxBytes) finish(failure('byte_limit')); else chunks.push(Buffer.from(chunk));
      });
      res.on('error', networkError);
      res.on('aborted', networkError);
      res.on('end', () => finish(null, Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', networkError);
    timer = setTimeout(() => finish(failure('timeout')), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort(); else req.end();
  });
}

/** @typedef {{url: string, title: string, company: string, text: string, verification: string, sha256: string}} PostingSnapshot */

// An iCIMS posting link answers with an empty frame around the real page. The
// posting itself, with its JobPosting record, is the same path with in_iframe=1.
function icimsPosting(value) {
  const url = postingUrl(value);
  return url.hostname.endsWith('.icims.com') && /^\/jobs\/\d+\/[^/]+\/job\/?$/.test(url.pathname) ? url : null;
}
function retrievalUrl(value) {
  const url = icimsPosting(value);
  if (!url) return value;
  url.searchParams.set('in_iframe', '1');
  return url.href;
}
// iCIMS adds display options to the query; the path alone names the posting.
function samePosting(a, b) {
  const [left, right] = [icimsPosting(a), icimsPosting(b)];
  if (!left || !right) return postingUrl(a).href === postingUrl(b).href;
  return left.origin === right.origin && left.pathname.replace(/\/$/, '') === right.pathname.replace(/\/$/, '');
}

// A BambooHR posting page is a script-only shell with no JobPosting record. The
// posting is the JSON its own page loads, on the same employer host and id.
const bambooPosting = value => {
  const url = postingUrl(value);
  return /^[a-z0-9][a-z0-9-]*\.bamboohr\.com$/.test(url.hostname) && /^\/careers\/\d+\/?$/.test(url.pathname) ? url : null;
};

async function fetchBambooSnapshot(source, options) {
  const page = source.origin + source.pathname.replace(/\/$/, '');
  let opening;
  try { opening = JSON.parse(await retrievePosting(`${page}/detail`, { ...options, jsonOnly: true }))?.result?.jobOpening; }
  catch (error) { throw stagedFailure(error, 'bamboohr_detail'); }
  const title = text(opening?.jobOpeningName), description = text(opening?.description), share = text(opening?.jobOpeningShareUrl);
  const shared = share && bambooPosting(share);
  if (!title || (share && (!shared || shared.origin + shared.pathname.replace(/\/$/, '') !== page))) throw failure('identity_mismatch', 'bamboohr_detail');
  await requireOpenDescription(/^open$/i.test(text(opening.jobOpeningStatus)), description, source, 'bamboohr_detail');
  if (options?.signal?.aborted) throw failure('cancelled', 'bamboohr_detail');
  const jd = JSON.stringify({ ...opening, description }, null, 2);
  // The record does not name the employer; its BambooHR account name does.
  return Object.freeze({ url: source.href, title, company: source.hostname.split('.')[0], text: jd,
    verification: 'bamboohr_open_detail_verified; eligibility and role-specific sponsorship not confirmed',
    sha256: createHash('sha256').update(jd).digest('hex') });
}

// A SmartRecruiters posting is read from the documented public Posting API, whose
// `active` flag says whether it is live (developers.smartrecruiters.com/docs/objects).
async function smartRecruitersPosting(value) {
  const url = postingUrl(value);
  if (url.hostname !== 'jobs.smartrecruiters.com') return null;
  const { resolveAtsApi } = await postingCore('liveness-api.mjs');
  const resolved = resolveAtsApi(url.origin + url.pathname);
  return resolved?.ats === 'smartrecruiters' ? { url, ...resolved } : null;
}

async function fetchSmartRecruitersSnapshot({ url, apiUrl, parts }, options) {
  const stage = 'smartrecruiters_detail';
  let posting;
  try { posting = JSON.parse(await retrievePosting(apiUrl, { ...options, jsonOnly: true })); }
  catch (error) { throw stagedFailure(error, stage); }
  const title = text(posting?.name), company = text(posting?.company?.name);
  if (!title || !company || String(posting.id) !== parts.id ||
      text(posting.company.identifier).toLowerCase() !== parts.company.toLowerCase()) throw failure('identity_mismatch', stage);
  // `creator` names a recruiter, which is not evidence about the job.
  const { jobAd, creator, ...record } = posting;
  const description = ['companyDescription', 'jobDescription', 'qualifications', 'additionalInformation']
    .map(key => [text(jobAd?.sections?.[key]?.title), text(jobAd?.sections?.[key]?.text)].filter(Boolean).join('\n')).filter(Boolean).join('\n\n');
  await requireOpenDescription(posting.active === true, description, url, stage);
  if (options?.signal?.aborted) throw failure('cancelled', stage);
  const jd = JSON.stringify({ ...record, description }, null, 2);
  return Object.freeze({ url: url.href, title, company, text: jd,
    verification: 'smartrecruiters_active_detail_verified; eligibility and role-specific sponsorship not confirmed',
    sha256: createHash('sha256').update(jd).digest('hex') });
}

// A Rippling record has no open/closed field. Its place on the employer's own current
// public board is the evidence that it is live, so both must name the same posting.
async function ripplingPosting(value) {
  const url = postingUrl(value);
  if (url.hostname !== 'ats.rippling.com') return null;
  const { ripplingPosting: resolve } = await postingCore('providers/rippling.mjs');
  const posting = resolve(url.href);
  return posting && { url, resolve, ...posting };
}

async function fetchRipplingSnapshot({ url, resolve, slug, id, listUrl, detailUrl }, options) {
  const stage = 'rippling_detail', started = Date.now();
  let board, posting;
  try {
    board = JSON.parse(await retrievePosting(listUrl, { ...options, jsonOnly: true }));
    const timeoutMs = (options?.timeoutMs ?? 15_000) - (Date.now() - started);
    if (timeoutMs <= 0) throw failure('timeout');
    posting = JSON.parse(await retrievePosting(detailUrl, { ...options, timeoutMs, jsonOnly: true }));
  } catch (error) { throw stagedFailure(error, stage); }
  const title = text(posting?.name), company = text(posting?.companyName);
  const listed = (Array.isArray(board?.items) ? board.items : []).some(item => {
    const entry = resolve(item?.url);
    return entry?.id === id && entry.slug === slug && text(item.name) === title;
  });
  if (!title || !company || posting.uuid !== id) throw failure('identity_mismatch', stage);
  const description = [text(posting.description?.role), text(posting.description?.company)].filter(Boolean).join('\n\n');
  await requireOpenDescription(listed, description, url, stage);
  if (options?.signal?.aborted) throw failure('cancelled', stage);
  // Only what describes the job: the rest is the application form and board styling.
  const { workLocations, employmentType, createdOn, payRangeDetails } = posting;
  const jd = JSON.stringify({ title, company, department: posting.department?.name, workLocations, employmentType: employmentType?.id ?? employmentType?.label,
    createdOn, payRangeDetails, jobLocation: posting.jsonLd?.jobLocation, applicantLocationRequirements: posting.jsonLd?.applicantLocationRequirements, description }, null, 2);
  return Object.freeze({ url: url.href, title, company, text: jd,
    verification: 'rippling_listed_detail_verified; eligibility and role-specific sponsorship not confirmed',
    sha256: createHash('sha256').update(jd).digest('hex') });
}

// Only a record the source marks open, with a real description that does not
// itself say the job is closed, is evidence of a live posting.
async function requireOpenDescription(open, description, source, stage) {
  if (!open || description.length > 100_000) throw failure('evidence_mismatch', stage);
  const { classifyLiveness } = await postingCore('liveness-core.mjs');
  const { decodeEntities } = await postingCore('providers/_html-entities.mjs');
  const visible = visibleText(description, decodeEntities);
  const live = classifyLiveness({ status: 200, requestedUrl: source.href, finalUrl: source.href, bodyText: visible });
  if (visible.replace(/\s+/g, ' ').trim().length < 200 ||
      (live.result === 'expired' && live.code !== 'insufficient_content') ||
      ['bot_challenge', 'auth_wall'].includes(live.code)) throw failure('evidence_mismatch', stage);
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
      (job.url && !samePosting(job.url, source)) ||
      (job.validThrough && (!Number.isFinite(Date.parse(job.validThrough)) || Date.parse(job.validThrough) <= +now))) throw failure();
  // Preserve ALL structured fields so location/employment/work-auth evidence
  // cannot be lost by extracting only the prose. Unknown remains unknown.
  const jd = JSON.stringify({ ...job, description }, null, 2);
  return Object.freeze({ url: source, title, company: text(job.hiringOrganization.name), text: jd,
    verification: 'retrieved_structured_posting; eligibility and role-specific sponsorship not confirmed',
    sha256: createHash('sha256').update(jd).digest('hex') });
}

// Ashby can put its complete JD only in JSON-LD while rendering a thin JS shell.
// Confirm the exact listed posting and its application URL using the existing
// fixed-host ATS resolver; never infer liveness from structured content alone.
async function confirmAshbyShell(snapshot, options, classifyLiveness, decodeEntities) {
  const source = postingUrl(snapshot.url);
  const { resolveAtsApi } = await postingCore('liveness-api.mjs');
  const resolved = resolveAtsApi(source.href);
  const match = source.pathname.match(/^\/([a-z0-9_-]+)\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i);
  if (source.hostname !== 'jobs.ashbyhq.com' || source.search || !match || resolved?.ats !== 'ashby' ||
      resolved.apiUrl !== `https://api.ashbyhq.com/posting-api/job-board/${match[1]}`) throw failure();
  const job = JSON.parse(snapshot.text);
  if (job.identifier?.value !== match[2]) throw failure('identity_mismatch');
  let board;
  try { board = JSON.parse(await retrievePosting(resolved.apiUrl, { ...options, jsonOnly: true })); }
  catch (error) { throw stagedFailure(error, 'ashby_board'); }
  const postings = Array.isArray(board?.jobs) ? board.jobs.filter(p => p?.id === match[2]) : [];
  if (postings.length !== 1) throw failure('identity_mismatch');
  const posting = postings[0];
  // isListed is not sufficient: require the provider's job-specific apply URL
  // and byte-identical JD, in addition to identity, title and publication date.
  if (posting.isListed !== true || posting.title !== snapshot.title ||
      posting.jobUrl !== source.href || posting.applyUrl !== `${source.href}/application` ||
      text(posting.descriptionHtml) !== job.description ||
      !text(posting.publishedAt) || !Number.isFinite(Date.parse(posting.publishedAt)) ||
      Date.parse(posting.publishedAt) > Date.now()) throw failure('evidence_mismatch');
  const visible = visibleText(job.description, decodeEntities);
  const live = classifyLiveness({ status: 200, requestedUrl: source.href, finalUrl: source.href, bodyText: visible });
  if (visible.replace(/\s+/g, ' ').trim().length < 200 ||
      (live.result === 'expired' && live.code !== 'insufficient_content') ||
      ['bot_challenge', 'auth_wall'].includes(live.code)) throw failure();
  if (options.signal?.aborted) throw failure('cancelled');
  return Object.freeze({ ...snapshot,
    verification: 'ashby_listed_application_url_verified; eligibility and role-specific sponsorship not confirmed' });
}

// Workday adds "-1", "-2"... to the public path when one requisition is posted
// more than once; jobReqId itself never carries that suffix.
const workdayRequisitionMatches = (pathId, jobReqId) =>
  Boolean(jobReqId) && (pathId === jobReqId || pathId.replace(/-\d{1,2}$/, '') === jobReqId);

// A known Workday SPA can return a complete JSON-LD posting inside an empty
// HTML shell. Use its resolved same-origin per-job detail only to confirm it,
// never to override an explicit closed, challenge, login or listing signal.
async function confirmWorkdayShell(snapshot, options, classifyLiveness, decodeEntities) {
  const source = postingUrl(snapshot.url);
  const { resolveAtsApi } = await postingCore('liveness-api.mjs');
  const resolved = resolveAtsApi(source.href);
  if (resolved?.ats !== 'workday' || postingUrl(resolved.apiUrl).origin !== source.origin) throw failure();
  const pathId = resolved.parts.jobPath.match(/_([a-z0-9-]+)$/i)?.[1];
  if (!pathId) throw failure('identity_mismatch');

  let info;
  try { info = JSON.parse(await retrievePosting(resolved.apiUrl, { ...options, jsonOnly: true }))?.jobPostingInfo; }
  catch (error) { throw stagedFailure(error, 'workday_detail'); }
  const description = text(info?.jobDescription);
  if (!workdayRequisitionMatches(pathId, text(info?.jobReqId)) ||
      text(info.title) !== snapshot.title || !text(info.externalUrl)) throw failure('identity_mismatch');
  const external = postingUrl(info.externalUrl);
  const externalDetail = resolveAtsApi(external.href);
  if (external.origin !== source.origin || externalDetail?.ats !== 'workday' ||
      externalDetail.parts.site.toLowerCase() !== resolved.parts.site.toLowerCase() ||
      externalDetail.parts.jobPath !== resolved.parts.jobPath) throw failure('identity_mismatch');
  if (info.canApply !== true || description.length < 200 || description.length > 100_000) throw failure('evidence_mismatch');

  const visible = visibleText(description, decodeEntities);
  if (visible.replace(/\s+/g, ' ').trim().length < 200) throw failure('evidence_mismatch');
  // canApply can disagree with the returned content. The replacement JD must
  // pass the same closure/challenge checks as the public page before archiving.
  // The 200-character threshold above replaces the general HTML-page length
  // heuristic; all actual negative content signals still block.
  const live = classifyLiveness({ status: 200, requestedUrl: source.href, finalUrl: source.href, bodyText: visible });
  if ((live.result === 'expired' && live.code !== 'insufficient_content') ||
      ['bot_challenge', 'auth_wall'].includes(live.code)) throw failure('evidence_mismatch');
  if (options.signal?.aborted) throw failure('cancelled');
  const jd = JSON.stringify({ ...JSON.parse(snapshot.text), description }, null, 2);
  return Object.freeze({ ...snapshot, text: jd,
    verification: 'workday_detail_verified; eligibility and role-specific sponsorship not confirmed',
    sha256: createHash('sha256').update(jd).digest('hex') });
}

// A document title and a "JavaScript required" notice are not page content.
const isBlankShell = (html, decodeEntities) =>
  !visibleText(html.replace(/<(title|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' '), decodeEntities).trim();

export async function fetchPostingSnapshot(url, options) {
  const started = Date.now();
  let body, snapshot, bamboo, smart, rippling;
  try { bamboo = bambooPosting(url); smart = await smartRecruitersPosting(url); rippling = await ripplingPosting(url); } catch (error) { throw stagedFailure(error, 'page'); }
  if (bamboo) return fetchBambooSnapshot(bamboo, options);
  if (smart) return fetchSmartRecruitersSnapshot(smart, options);
  if (rippling) return fetchRipplingSnapshot(rippling, options);
  try {
    body = await retrievePosting(retrievalUrl(url), options);
    snapshot = parsePosting(body, url);
  } catch (error) { throw stagedFailure(error, 'page'); }
  if (!body.trim().startsWith('{') && !body.trim().startsWith('[')) {
    const { classifyLiveness } = await postingCore('liveness-core.mjs');
    const { decodeEntities } = await postingCore('providers/_html-entities.mjs');
    const visible = visibleText(body, decodeEntities);
    const live = classifyLiveness({ status: 200, requestedUrl: url, finalUrl: url, bodyText: visible });
    const host = postingUrl(url).hostname;
    const [stage, confirm] = host === 'jobs.ashbyhq.com' ? ['ashby_board', confirmAshbyShell]
      : host.endsWith('.myworkdayjobs.com') && isBlankShell(body, decodeEntities) ? ['workday_detail', confirmWorkdayShell]
        : [];
    if (live.code === 'insufficient_content' && confirm) {
      // Both responses share the original deadline and byte budget. No retries.
      const timeoutMs = (options?.timeoutMs ?? 15_000) - (Date.now() - started);
      const maxBytes = (options?.maxBytes ?? 1_000_000) - Buffer.byteLength(body);
      if (timeoutMs <= 0 || maxBytes <= 0) throw failure(timeoutMs <= 0 ? 'timeout' : 'byte_limit', stage);
      try {
        return await confirm(snapshot, { ...options, timeoutMs, maxBytes }, classifyLiveness, decodeEntities);
      } catch (error) { throw stagedFailure(error, stage); }
    }
    if (live.result === 'expired' || ['bot_challenge', 'auth_wall'].includes(live.code)) throw failure();
  }
  if (options?.signal?.aborted) throw failure('cancelled', 'page');
  return snapshot;
}

export function assertPostingArchive(report, posting) {
  const sections = [...report.matchAll(/^## Job Description \(archived verbatim\)[ \t]*\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm)];
  if (sections.length !== 1 || sections[0][1].trim() !== posting.text)
    throw new Error('The report changed or omitted the backend-verified posting. Nothing was saved.');
}

const ARCHIVE_HEADING = '## Job Description (archived verbatim)';

// The model assesses the posting; it is not an archival source. Preserve an
// optional legacy terminal section only as a boundary, not as archive data.
export function attachVerifiedPostingArchive(report, posting, sealedUrl) {
  if (typeof posting?.text !== 'string' || !posting.text ||
      postingUrl(sealedUrl).href !== posting.url ||
      createHash('sha256').update(posting.text).digest('hex') !== posting.sha256) {
    throw new Error('Backend-verified posting does not match the sealed report.');
  }
  const headings = [...report.matchAll(/^ {0,3}#{1,6}[ \t]+Job Description\b[^\r\n]*/gmi)];
  let body = report;
  if (headings.length) {
    const heading = headings[0];
    if (headings.length !== 1 || ![ARCHIVE_HEADING, '## Job Description'].includes(heading[0].trimEnd()) ||
        /^ {0,3}#{1,6}(?:[ \t]|\r?$)/m.test(report.slice(heading.index + heading[0].length))) {
      throw new Error('Report has an ambiguous Job Description section.');
    }
    body = report.slice(0, heading.index);
  }
  const result = body.trimEnd() + '\n\n' + ARCHIVE_HEADING + '\n' + posting.text + '\n';
  assertPostingArchive(result, posting);
  return result;
}
