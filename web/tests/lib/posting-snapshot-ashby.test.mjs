import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { fetchPostingSnapshot, parsePosting, publicLookup, assertPostingArchive } from '../../src/lib/posting-snapshot.mjs';
import { job as fixture } from '../helpers/posting-network-fixture.mjs';

const id = '11111111-2222-4333-8444-555555555555';
const url = `https://jobs.ashbyhq.com/fictional/${id}`;
const api = 'https://api.ashbyhq.com/posting-api/job-board/fictional';
const job = { ...fixture, url, identifier: { value: id }, datePosted: '2020-01-01' };
const posting = { id, title: job.title, jobUrl: url, applyUrl: `${url}/application`,
  isListed: true, publishedAt: '2020-01-01T00:00:00Z', descriptionHtml: job.description };
const html = (value = job, banner = 'Enable JavaScript to view this posting.') =>
  `<main>${banner}</main><script type="application/ld+json">${JSON.stringify(value)}</script>`;

// No sockets, models or application writes. The real backend verifier calls
// this two-response transport; every unexpected third request fails the test.
function transport({ page = html(), pageStatus = 200, board = { jobs: [posting] },
  status = 200, type = 'application/json', encoding = '', hold = false,
  pageDelay = 0, holdPage = false, onBoard } = {}) {
  const calls = [];
  return { calls, request(target, options, callback) {
    assert.ok(calls.length < 2);
    const first = calls.length === 0;
    const call = { url: String(target), options, destroyed: false };
    calls.push(call);
    const req = new EventEmitter();
    req.destroy = () => { call.destroyed = true; };
    req.end = () => {
      const respond = () => {
        if (!first) onBoard?.();
        if (call.destroyed || (first && holdPage) || (!first && hold)) return;
        const res = new PassThrough();
        res.statusCode = first ? pageStatus : status;
        res.headers = { 'content-type': first ? 'text/html' : type,
          'content-encoding': first ? '' : encoding, location: 'http://127.0.0.1/private' };
        callback(res);
        res.end(first ? page : typeof board === 'string' ? board : JSON.stringify(board));
      };
      if (first && pageDelay) setTimeout(respond, pageDelay);
      else queueMicrotask(respond);
    };
    return req;
  } };
}

test('thin Ashby shell requires the exact listed job, matching JD and application URL', async () => {
  const t = transport();
  const snapshot = await fetchPostingSnapshot(url, t);
  assert.match(snapshot.verification, /^ashby_listed_application_url_verified/);
  assert.match(snapshot.verification, /sponsorship not confirmed/);
  assert.equal(snapshot.text, parsePosting(html(), url).text);
  assert.equal(snapshot.sha256, parsePosting(html(), url).sha256);
  assertPostingArchive(`## Job Description (archived verbatim)\n${snapshot.text}`, snapshot);
  assert.deepEqual(t.calls.map(c => c.url), [url, api]);
  for (const call of t.calls) {
    assert.equal(call.options.lookup, publicLookup);
    assert.equal(call.options.agent, false);
    assert.equal(call.options.method, 'GET');
    assert.deepEqual(Object.keys(call.options.headers).sort(), ['accept', 'accept-encoding']);
    assert.equal(call.options.rejectUnauthorized, undefined); // Node's TLS verification stays enabled.
  }
  assert.equal(t.calls[1].options.headers.accept, 'application/json');
});

for (const [label, change] of [
  ['missing listed status', { isListed: undefined }],
  ['unlisted status', { isListed: false }],
  ['string listed status', { isListed: 'true' }],
  ['wrong requisition', { id: 'other' }],
  ['wrong title', { title: 'Other role' }],
  ['wrong board', { jobUrl: url.replace('/fictional/', '/other/') }],
  ['missing application URL', { applyUrl: undefined }],
  ['cross-origin application URL', { applyUrl: 'https://example.com/application' }],
  ['wrong application requisition', { applyUrl: `${url.replace(id, 'other')}/application` }],
  ['application URL with credentials', { applyUrl: `${url.replace('https://', 'https://user@')}/application` }],
  ['changed source description', { descriptionHtml: job.description + ' Invented requirement.' }],
  ['missing publication date', { publishedAt: undefined }],
  ['non-string publication date', { publishedAt: 0 }],
  ['future publication date', { publishedAt: '2999-01-01T00:00:00Z' }],
]) test(`Ashby rejects ${label}`, async () => {
  const t = transport({ board: { jobs: [{ ...posting, ...change }] } });
  await assert.rejects(fetchPostingSnapshot(url, t), /failed safely/);
  assert.equal(t.calls.length, 2);
});

test('missing or duplicate board records cannot confirm a posting', async () => {
  for (const board of [{}, { jobs: [] }, { jobs: [posting, posting] }])
    await assert.rejects(fetchPostingSnapshot(url, transport({ board })), /failed safely/);
});

test('source identity and canonical path are required before requesting the board', async () => {
  for (const [source, value] of [
    [url, { ...job, identifier: { value: 'wrong' } }],
    [url, { ...job, identifier: undefined }],
    [`${url}/application`, { ...job, url: `${url}/application` }],
    [`${url}?other=1`, { ...job, url: `${url}?other=1` }],
    [url.replace('jobs.ashbyhq.com', 'example.com'), { ...job, url: url.replace('jobs.ashbyhq.com', 'example.com') }],
  ]) {
    const t = transport({ page: html(value) });
    await assert.rejects(fetchPostingSnapshot(source, t), /failed safely/);
    assert.equal(t.calls.length, 1);
  }
});

test('404, redirects, closure, challenge, listing and expired JSON-LD never reach the API', async () => {
  for (const options of [
    { pageStatus: 404 }, { pageStatus: 302 }, { pageStatus: 429 },
    { page: html(job, 'This position is closed and no longer accepting applications.') },
    { page: html(job, 'Verify you are human') },
    { page: html(job, '99 jobs found') },
    { page: html({ ...job, validThrough: '2000-01-01' }) },
  ]) {
    const t = transport(options);
    await assert.rejects(fetchPostingSnapshot(url, t), /failed safely/);
    assert.equal(t.calls.length, 1);
  }
});

test('even identical descriptions cannot carry closure, challenge, listing or thin content', async () => {
  for (const description of [
    'This position is closed and no longer accepting applications. ',
    'Verify you are human. ', '99 jobs found. ',
    '<b></b>',
  ].map(prefix => prefix.repeat(40))) {
    const t = transport({ page: html({ ...job, description }),
      board: { jobs: [{ ...posting, descriptionHtml: description }] } });
    await assert.rejects(fetchPostingSnapshot(url, t), /failed safely/);
  }
});

test('board requests reject redirects, 429, non-JSON, encoded and malformed responses without retry', async () => {
  for (const options of [{ status: 302 }, { status: 429 }, { type: 'text/html' },
    { encoding: 'gzip' }, { board: 'not JSON' }]) {
    const t = transport(options);
    await assert.rejects(fetchPostingSnapshot(url, t), /failed safely/);
    assert.equal(t.calls.length, 2);
  }
});

test('page and board share the original byte budget', async () => {
  const t = transport();
  const maxBytes = Buffer.byteLength(html()) + Buffer.byteLength(JSON.stringify({ jobs: [posting] })) - 1;
  await assert.rejects(fetchPostingSnapshot(url, { ...t, maxBytes }), /failed safely/);
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1].destroyed, true);
});

test('page and board share the deadline, with cancellation and no subsequent request', async () => {
  // Wide enough for a slow runner: Windows timers tick every 15 ms or so, and the
  // page must arrive before the deadline for the board to be asked at all.
  const timed = transport({ pageDelay: 20, hold: true });
  await assert.rejects(fetchPostingSnapshot(url, { ...timed, timeoutMs: 1000 }), /failed safely/);
  assert.equal(timed.calls.length, 2);
  assert.equal(timed.calls[1].destroyed, true);
  const controller = new AbortController();
  const cancelled = transport({ onBoard: () => controller.abort() });
  await assert.rejects(fetchPostingSnapshot(url, { ...cancelled, signal: controller.signal }));
  assert.equal(cancelled.calls.length, 2);
  assert.equal(cancelled.calls[1].destroyed, true);
  const preCancelled = transport();
  await assert.rejects(fetchPostingSnapshot(url, { ...preCancelled, signal: controller.signal }));
  assert.equal(preCancelled.calls.length, 0);
});

test('ordinary substantive pages retain their existing one-request behavior', async () => {
  const t = transport({ page: html(job, 'Read the complete fictional job description here. '.repeat(12)) });
  const result = await fetchPostingSnapshot(url, t);
  assert.equal(result.verification, parsePosting(html(), url).verification);
  assert.equal(t.calls.length, 1);
});

// Diagnostics use the same backend entry point as the dashboard. No real network.
for (const [label, settings, stage, code, calls] of [
  ['page timeout', { holdPage: true, timeoutMs: 10 }, 'page', 'timeout', 1],
  ['board timeout', { hold: true, timeoutMs: 1000 }, 'ashby_board', 'timeout', 2],
  ['page 429', { pageStatus: 429 }, 'page', 'rate_limited', 1],
  ['board 429', { status: 429 }, 'ashby_board', 'rate_limited', 2],
  ['wrong requisition', { board: { jobs: [{ ...posting, id: 'other' }] } }, 'ashby_board', 'identity_mismatch', 2],
  ['changed JD', { board: { jobs: [{ ...posting, descriptionHtml: 'untrusted private text' }] } }, 'ashby_board', 'evidence_mismatch', 2],
]) test(`safe diagnostics distinguish ${label} without retry`, async () => {
  const t = transport(settings);
  await assert.rejects(fetchPostingSnapshot(url, { ...t, timeoutMs: settings.timeoutMs }), error => {
    assert.equal(error.stage, stage);
    assert.equal(error.code, code);
    assert.match(error.message, /no model was started/);
    assert.doesNotMatch(error.message, /https:|fictional|11111111|untrusted private text/);
    return true;
  });
  assert.equal(t.calls.length, calls);
  assert.equal(t.calls.at(-1).destroyed, code === 'timeout' || code === 'rate_limited');
});

test('native errors and cancellation reasons cannot leak into diagnostics', async () => {
  const privateText = 'https://secret.example/private?token=PRIVATE';
  const t = transport();
  const request = () => {
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () => queueMicrotask(() => req.emit('error', new Error(privateText)));
    return req;
  };
  await assert.rejects(fetchPostingSnapshot(url, { request }), error => {
    assert.equal(error.code, 'network_error');
    assert.equal(error.stage, 'page');
    assert.ok(!error.message.includes(privateText));
    return true;
  });
  const controller = new AbortController();
  controller.abort(new Error(privateText));
  await assert.rejects(fetchPostingSnapshot(url, { ...t, signal: controller.signal }), error => {
    assert.equal(error.code, 'cancelled');
    assert.ok(!error.message.includes(privateText));
    return true;
  });
  assert.equal(t.calls.length, 0);
});


test('board cancellation is distinct from a timeout and hides the abort reason', async () => {
  const controller = new AbortController();
  const t = transport({ onBoard: () => controller.abort(new Error('PRIVATE_ABORT_REASON')) });
  await assert.rejects(fetchPostingSnapshot(url, { ...t, signal: controller.signal }), error => {
    assert.equal(error.stage, 'ashby_board');
    assert.equal(error.code, 'cancelled');
    assert.doesNotMatch(error.message, /PRIVATE_ABORT_REASON/);
    return true;
  });
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1].destroyed, true);
});
