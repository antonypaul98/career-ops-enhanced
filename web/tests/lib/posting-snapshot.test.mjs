import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { parsePosting, postingUrl, publicLookup, retrievePosting, assertPostingArchive, attachVerifiedPostingArchive, fetchPostingSnapshot } from '../../src/lib/posting-snapshot.mjs';
import { job, postingUrl as url } from '../helpers/posting-network-fixture.mjs';

test('only public HTTPS URLs without credentials or alternate ports are accepted', () => {
  assert.equal(postingUrl(url).href, url);
  for (const bad of ['http://example.com/job', 'https://user:pass@example.com/job', 'https://localhost/job', 'https://127.0.0.1/job', 'https://[::1]/job', 'https://example.com:444/job', 'https://example.com/job#data'])
    assert.throws(() => postingUrl(bad));
});

test('actual socket DNS rejects private and mixed answers, not a separate precheck', async () => {
  for (const ips of [['127.0.0.1'], ['169.254.169.254'], ['10.0.0.4'], ['::1'], ['93.184.216.34', '192.168.0.1'], ['93.184.216.34']]) {
    const result = await new Promise(resolve => publicLookup('example.com', { all: true }, (error, records) => resolve({ error, records }),
      (_host, _options, callback) => callback(null, ips.map(address => ({ address, family: address.includes(':') ? 6 : 4 })))));
    assert.equal(Boolean(result.error), ips.length !== 1 || ips[0] !== '93.184.216.34');
  }
});

test('complete single live JobPosting keeps full structured evidence and exact archive binding', () => {
  const snapshot = parsePosting('<script type="application/ld+json">' + JSON.stringify(job) + '</script>', url);
  assert.match(snapshot.text, /FULL_TIME/); assert.match(snapshot.text, /Eligibility needs confirmation/);
  assert.match(snapshot.sha256, /^[a-f0-9]{64}$/);
  assertPostingArchive('## Job Description (archived verbatim)\n' + snapshot.text + '\n', snapshot);
  for (const body of [snapshot.text.replace('Python', 'Invented'), '```json\n' + snapshot.text + '\n```', 'missing'])
    assert.throws(() => assertPostingArchive('## Job Description (archived verbatim)\n' + body, snapshot));
});

test('thin, expired, mismatched, ambiguous and invalid postings cannot start evaluation', () => {
  for (const value of [{}, { ...job, description: 'Login to view' }, { ...job, validThrough: '2020-01-01' },
    { ...job, validThrough: 'unknown' }, { ...job, url: 'https://example.com/other' }, [job, job]])
    assert.throws(() => parsePosting(JSON.stringify(value), url));
  assert.throws(() => parsePosting('<html>Login or CAPTCHA</html>', url));
});

test('backend attaches the exact JSON snapshot, ignoring an optional final model copy', () => {
  const snapshot = parsePosting(JSON.stringify({ ...job, description: job.description + '\n## Job Description\nquoted heading' }), url);
  const analysis = '## Score Evidence\nPartial.';
  const heading = '## Job Description (archived verbatim)';
  const expected = analysis + '\n\n' + heading + '\n' + snapshot.text + '\n';
  for (const report of [analysis, analysis + '\n' + heading + '\nParaphrased.',
    analysis + '\n## Job Description\nDifferent wording.']) {
    assert.equal(attachVerifiedPostingArchive(report, snapshot, url), expected);
  }
  assert.throws(() => attachVerifiedPostingArchive(analysis, snapshot, url + '-different'));
  assert.throws(() => attachVerifiedPostingArchive(analysis, { ...snapshot, text: snapshot.text + ' changed' }, url));
  for (const tail of [heading + '\n\n## Job Description\nDuplicate',
    heading + '\n\n### Score Evidence\nConflicting analysis',
    '### Job Description (archived verbatim)\nNoncanonical heading']) {
    assert.throws(() => attachVerifiedPostingArchive(analysis + '\n' + tail, snapshot, url));
  }
});

function transport({ status = 200, chunks = ['body'], hold = false, contentType = 'text/html' } = {}) {
  const state = { calls: 0, destroyed: false };
  state.request = (target, options, callback) => {
    state.calls++; state.options = options;
    assert.equal(String(target), url);
    const req = new EventEmitter(); req.destroy = () => { state.destroyed = true; };
    req.end = () => queueMicrotask(() => {
      if (hold) return;
      const res = new PassThrough(); res.statusCode = status; res.headers = { 'content-type': contentType, location: 'http://127.0.0.1/secret' };
      callback(res); chunks.forEach(chunk => res.write(chunk)); res.end();
    });
    return req;
  };
  return state;
}
test('transport has no credentials, redirects, proxy agent or candidate context', async () => {
  const t = transport();
  assert.equal(await retrievePosting(url, t), 'body');
  assert.equal(t.calls, 1); assert.equal(t.options.agent, false);
  assert.equal(t.options.lookup, publicLookup);
  assert.deepEqual(Object.keys(t.options.headers).sort(), ['accept', 'accept-encoding']);
});
test('redirect, bad content type, oversized response and stalled socket fail closed', async () => {
  for (const settings of [{ status: 302 }, { contentType: 'text/plain' }, { chunks: ['too long'], maxBytes: 3 }, { hold: true, timeoutMs: 10 }]) {
    const t = transport(settings);
    await assert.rejects(retrievePosting(url, { ...t, ...settings }), /failed safely/);
    assert.equal(t.calls, 1); assert.equal(t.destroyed, true);
  }
});
test('cancellation aborts retrieval; already-cancelled requests do not open a socket', async () => {
  const controller = new AbortController(), t = transport({ hold: true });
  const pending = retrievePosting(url, { ...t, signal: controller.signal });
  controller.abort(); await assert.rejects(pending); assert.equal(t.destroyed, true);
  assert.throws(() => retrievePosting(url, { ...t, signal: controller.signal }));
  assert.equal(t.calls, 1);
});

test('stale JSON-LD cannot hide a closed posting or CAPTCHA from the backend', async () => {
  for (const banner of ['This position is closed and no longer accepting applications.', 'Verify you are human']) {
    const t = transport({ chunks: ['<main>' + banner + '</main><script type="application/ld+json">' + JSON.stringify(job) + '</script>'] });
    await assert.rejects(fetchPostingSnapshot(url, t), /failed safely/);
  }
});
