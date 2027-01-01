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

const workdayUrl = 'https://example.wd5.myworkdayjobs.com/en-US/FictionalCareers/job/Fictional-City/Platform-Engineer_R001234';
const workdayApi = 'https://example.wd5.myworkdayjobs.com/wday/cxs/example/FictionalCareers/job/Fictional-City/Platform-Engineer_R001234';
const workdayJob = { ...job, title: 'Platform Engineer', url: workdayUrl };
const workdayDescription = '<p>Fictional platform team role. ' + 'Design and maintain reliable internal build systems. '.repeat(8) + '</p>';
const workdayInfo = {
  canApply: true, jobReqId: 'R001234', title: workdayJob.title,
  externalUrl: workdayUrl.replace('/en-US/', '/'), jobDescription: workdayDescription,
};
const workdayHtml = (banner = '', value = workdayJob) =>
  '<main>' + banner + '</main><script type="application/ld+json">' + JSON.stringify(value) + '</script>';

function workdayTransport({ html = workdayHtml(), detail = JSON.stringify({ jobPostingInfo: workdayInfo }), detailType = 'application/json; charset=utf-8', detailStatus = 200, detailEncoding = '', holdDetail = false, onDetail } = {}) {
  const calls = [];
  return { calls, request(target, requestOptions, callback) {
    calls.push({ url: String(target), options: requestOptions });
    const page = calls.length === 1;
    const req = new EventEmitter();
    req.destroy = () => { calls.at(-1).destroyed = true; };
    req.end = () => queueMicrotask(() => {
      const res = new PassThrough();
      res.statusCode = page ? 200 : detailStatus;
      res.headers = { 'content-type': page ? 'text/html' : detailType, 'content-encoding': page ? '' : detailEncoding };
      callback(res);
      if (!page) onDetail?.();
      if (page || !holdDetail) res.end(page ? html : detail);
    });
    return req;
  } };
}

test('blank Workday shell accepts only the matching same-origin public CXS detail', async () => {
  const t = workdayTransport();
  const snapshot = await fetchPostingSnapshot(workdayUrl, t);
  assert.deepEqual(t.calls.map(call => call.url), [workdayUrl, workdayApi]);
  assert.deepEqual(t.calls.map(call => call.options.headers.accept), ['text/html,application/ld+json', 'application/json']);
  assert.equal(t.calls[1].options.lookup, publicLookup);
  assert.equal(t.calls[1].options.agent, false);
  assert.equal(snapshot.url, workdayUrl);
  assert.match(snapshot.verification, /^workday_detail_verified; eligibility/);
  assert.equal(JSON.parse(snapshot.text).description, workdayDescription);
  assert.equal(JSON.parse(snapshot.text).employmentType, workdayJob.employmentType);
  assert.notEqual(snapshot.sha256, parsePosting(workdayHtml(), workdayUrl).sha256);
  assertPostingArchive('## Job Description (archived verbatim)\n' + snapshot.text + '\n', snapshot);
});

test('Workday CXS rejects missing acceptance, mismatched identity and incomplete description', async () => {
  for (const changes of [
    { canApply: false }, { canApply: undefined }, { jobReqId: 'R009999' },
    { title: 'Unrelated role' }, { externalUrl: undefined },
    { externalUrl: workdayUrl.replace('/FictionalCareers/', '/OtherCareers/') },
    { externalUrl: workdayUrl.replace('example.wd5', 'other.wd5') },
    { externalUrl: workdayUrl.replace('Fictional-City', 'Different-City') },
    { jobDescription: '<p>' + ' '.repeat(230) + '</p>' },
  ]) {
    const t = workdayTransport({ detail: JSON.stringify({ jobPostingInfo: { ...workdayInfo, ...changes } }) });
    await assert.rejects(fetchPostingSnapshot(workdayUrl, t), /failed safely/);
    assert.equal(t.calls.length, 2);
  }
});

test('verified Workday detail retains its 200-character substantive-content threshold', async () => {
  const description = 'Maintain reliable platform systems. '.repeat(7);
  assert.ok(description.trim().length >= 200 && description.trim().length < 300);
  const t = workdayTransport({ detail: JSON.stringify({ jobPostingInfo: {
    ...workdayInfo, jobDescription: '<p>' + description + '</p>',
  } }) });
  const snapshot = await fetchPostingSnapshot(workdayUrl, t);
  assert.match(snapshot.verification, /^workday_detail_verified/);
  assert.equal(JSON.parse(snapshot.text).description, '<p>' + description + '</p>');
});

test('Workday detail does not follow a redirect or accept an error, HTML or invalid JSON', async () => {
  for (const settings of [{ detailStatus: 302 }, { detailStatus: 403 }, { detailStatus: 404 },
    { detailStatus: 429 }, { detailStatus: 500 }, { detailEncoding: 'gzip' },
    { detailType: 'text/html' }, { detail: '{malformed' }]) {
    const t = workdayTransport(settings);
    await assert.rejects(fetchPostingSnapshot(workdayUrl, t), /failed safely/);
    assert.equal(t.calls.length, 2);
  }
});

test('Workday detail preserves cancellation, timeout and response-size limits without retries', async () => {
  const controller = new AbortController();
  const cancelled = workdayTransport({ holdDetail: true, onDetail: () => controller.abort() });
  await assert.rejects(fetchPostingSnapshot(workdayUrl, { ...cancelled, signal: controller.signal }));
  assert.equal(cancelled.calls.length, 2);
  assert.equal(cancelled.calls[1].destroyed, true);

  const stalled = workdayTransport({ holdDetail: true });
  await assert.rejects(fetchPostingSnapshot(workdayUrl, { ...stalled, timeoutMs: 10 }), /failed safely/);
  assert.equal(stalled.calls.length, 2);
  assert.equal(stalled.calls[1].destroyed, true);

  const oversized = workdayTransport({ detail: 'x'.repeat(workdayHtml().length + 101) });
  await assert.rejects(fetchPostingSnapshot(workdayUrl, { ...oversized, maxBytes: workdayHtml().length + 100 }), /failed safely/);
  assert.equal(oversized.calls.length, 2);
  assert.equal(oversized.calls[1].destroyed, true);
});

test('Workday acceptance cannot override closure, challenge or listing content in its detail', async () => {
  for (const banner of [
    'This position is closed and no longer accepting applications.',
    'Verify you are human',
    '99 jobs found',
  ]) {
    const t = workdayTransport({ detail: JSON.stringify({ jobPostingInfo: {
      ...workdayInfo, jobDescription: '<p>' + banner + '</p>' + workdayDescription,
    } }) });
    await assert.rejects(fetchPostingSnapshot(workdayUrl, t), /failed safely/);
    assert.equal(t.calls.length, 2);
  }
});

test('closed, challenge and expired Workday pages never trigger the detail fallback', async () => {
  for (const html of [
    workdayHtml('This position is closed and no longer accepting applications.'),
    workdayHtml('Verify you are human'),
    workdayHtml('Login to view this posting'),
    workdayHtml('', { ...workdayJob, validThrough: '2020-01-01' }),
  ]) {
    const t = workdayTransport({ html });
    await assert.rejects(fetchPostingSnapshot(workdayUrl, t), /failed safely/);
    assert.equal(t.calls.length, 1);
  }
});

test('a blank shell from a different provider never triggers Workday fallback', async () => {
  const t = workdayTransport({ html: workdayHtml('', job) });
  await assert.rejects(fetchPostingSnapshot(url, t), /failed safely/);
  assert.equal(t.calls.length, 1);
});

test('Workday page and detail share the same cumulative byte budget', async () => {
  const html = workdayHtml();
  const detail = JSON.stringify({ jobPostingInfo: workdayInfo });
  const maxBytes = Math.max(Buffer.byteLength(html), Buffer.byteLength(detail));
  const t = workdayTransport({ html, detail });
  await assert.rejects(fetchPostingSnapshot(workdayUrl, { ...t, maxBytes }), /failed safely/);
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1].destroyed, true);
});

test('a Workday shell holding only a title and JavaScript notice is still confirmed by its detail', async () => {
  const html = '<head><title>Platform Engineer</title></head><noscript>You need to enable JavaScript to run this app.</noscript>' + workdayHtml();
  const t = workdayTransport({ html });
  assert.match((await fetchPostingSnapshot(workdayUrl, t)).verification, /^workday_detail_verified/);
  const partial = workdayTransport({ html: workdayHtml('Something unexpected happened') });
  await assert.rejects(fetchPostingSnapshot(workdayUrl, partial), /failed safely/);
  assert.equal(partial.calls.length, 1);
});

test('a reposted Workday requisition suffix matches only its own requisition', async () => {
  const repostUrl = workdayUrl + '-1';
  const settings = jobReqId => ({
    html: workdayHtml('', { ...workdayJob, url: repostUrl }),
    detail: JSON.stringify({ jobPostingInfo: { ...workdayInfo, jobReqId, externalUrl: workdayInfo.externalUrl + '-1' } }),
  });
  assert.match((await fetchPostingSnapshot(repostUrl, workdayTransport(settings('R001234')))).verification, /^workday_detail_verified/);
  for (const other of ['R00123', 'R001235', '']) {
    await assert.rejects(fetchPostingSnapshot(repostUrl, workdayTransport(settings(other))), /workday_detail: identity_mismatch/);
  }
  // The suffix never excuses a detail that belongs to the other public path.
  const wrongPath = settings('R001234');
  wrongPath.detail = JSON.stringify({ jobPostingInfo: workdayInfo });
  await assert.rejects(fetchPostingSnapshot(repostUrl, workdayTransport(wrongPath)), /workday_detail: identity_mismatch/);
});

test('Workday failures report a sanitized stage and code without the URL or response body', async () => {
  for (const [settings, code] of [
    [{ detailStatus: 429 }, 'rate_limited'], [{ detailStatus: 404 }, 'http_status'],
    [{ detailType: 'text/html' }, 'invalid_response'],
    [{ detail: JSON.stringify({ jobPostingInfo: { ...workdayInfo, canApply: false } }) }, 'evidence_mismatch'],
  ]) {
    await assert.rejects(fetchPostingSnapshot(workdayUrl, workdayTransport(settings)), error => {
      assert.match(error.message, new RegExp('workday_detail: ' + code));
      assert.doesNotMatch(error.message, /myworkdayjobs|R001234|Fictional/);
      return true;
    });
  }
});

// Public iCIMS links answer with a frame; the JobPosting is on the in_iframe=1 page.
const icimsUrl = 'https://careers-example.icims.com/jobs/1234/platform-engineer/job';
function icimsTransport(value, visible = job.description.repeat(3) + ' Apply for this job online') {
  const calls = [];
  return { calls, request(target, _options, callback) {
    calls.push(String(target));
    const framed = new URL(target).searchParams.get('in_iframe') === '1';
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () => queueMicrotask(() => {
      const res = new PassThrough();
      res.statusCode = 200; res.headers = { 'content-type': 'text/html' };
      callback(res);
      res.end(framed ? '<main>' + visible + '</main><script type="application/ld+json">' + JSON.stringify(value) + '</script>' : '<iframe id="icims_content_iframe"></iframe>');
    });
    return req;
  } };
}

test('an iCIMS posting is read from its inner page and kept under its public link', async () => {
  for (const own of [icimsUrl, icimsUrl + '?in_iframe=1&mobile=false', undefined]) {
    const t = icimsTransport({ ...job, url: own });
    const snapshot = await fetchPostingSnapshot(icimsUrl, t);
    assert.equal(snapshot.url, icimsUrl);
    assert.deepEqual(t.calls, [icimsUrl + '?in_iframe=1']);
  }
});

test('an iCIMS page describing another posting or another employer host is refused', async () => {
  for (const own of [icimsUrl.replace('1234', '9999'), icimsUrl.replace('careers-example', 'careers-other'), 'https://example.com/jobs/1234/platform-engineer/job'])
    await assert.rejects(fetchPostingSnapshot(icimsUrl, icimsTransport({ ...job, url: own })), /failed safely/);
});

test('a closed or contentless iCIMS inner page is still refused', async () => {
  for (const visible of ['', 'This position is closed and no longer accepting applications.'])
    await assert.rejects(fetchPostingSnapshot(icimsUrl, icimsTransport({ ...job, url: icimsUrl }, visible)), /failed safely/);
});

// A BambooHR page is a script-only shell; the posting is its own detail record.
const bambooUrl = 'https://example.bamboohr.com/careers/15';
const opening = { jobOpeningName: 'Platform Engineer', jobOpeningStatus: 'Open', jobOpeningShareUrl: bambooUrl,
  datePosted: '2026-12-30', employmentStatusLabel: 'Full-Time', atsLocation: { city: 'Austin', state: 'Texas', country: 'United States' },
  description: '<p>' + 'Build and run the synthetic delivery platform for our teams. '.repeat(6) + '</p>' };
function bambooTransport(value, { status = 200 } = {}) {
  const calls = [];
  return { calls, request(target, _options, callback) {
    calls.push(String(target));
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () => queueMicrotask(() => {
      const res = new PassThrough();
      res.statusCode = status; res.headers = { 'content-type': 'application/json' };
      callback(res);
      res.end(JSON.stringify({ result: { jobOpening: value } }));
    });
    return req;
  } };
}

test('an open BambooHR posting is scored from its own detail record', async () => {
  for (const link of [bambooUrl, bambooUrl + '/']) {
    const t = bambooTransport(opening);
    const snapshot = await fetchPostingSnapshot(link, t);
    assert.deepEqual(t.calls, [bambooUrl + '/detail']);
    assert.deepEqual([snapshot.url, snapshot.title, snapshot.company], [link, 'Platform Engineer', 'example']);
    assert.deepEqual(JSON.parse(snapshot.text), opening);
  }
});

test('a BambooHR posting that is closed, unstated, thin, mismatched or unreachable is refused', async () => {
  for (const change of [{ jobOpeningStatus: 'Closed' }, { jobOpeningStatus: undefined }, { description: '<p>Soon</p>' }, { jobOpeningName: '' },
    { description: opening.description + ' This position is closed and no longer accepting applications.' },
    { jobOpeningShareUrl: 'https://example.bamboohr.com/careers/16' }, { jobOpeningShareUrl: 'https://other.bamboohr.com/careers/15' }])
    await assert.rejects(fetchPostingSnapshot(bambooUrl, bambooTransport({ ...opening, ...change })), /bamboohr_detail/);
  await assert.rejects(fetchPostingSnapshot(bambooUrl, bambooTransport(null)), /bamboohr_detail/);
  await assert.rejects(fetchPostingSnapshot(bambooUrl, bambooTransport(opening, { status: 302 })), /http_status/);
});

// A SmartRecruiters posting is read from its record in the public Posting API.
const smartUrl = 'https://jobs.smartrecruiters.com/ExampleCo2/744000111111111-platform-engineer';
const smartPosting = { id: '744000111111111', name: 'Platform Engineer', active: true, releasedDate: '2026-12-30T10:00:00.000Z',
  company: { name: 'Example Co', identifier: 'ExampleCo2' }, creator: { name: 'Synthetic Recruiter' }, location: { city: 'Austin', region: 'TX', country: 'us' },
  jobAd: { sections: { jobDescription: { title: 'Job Description', text: '<p>' + 'Build and run the synthetic delivery platform. '.repeat(8) + '</p>' }, qualifications: { title: 'Qualifications', text: '<p>Kubernetes</p>' } } } };
function smartTransport(value, status = 200) {
  const calls = [];
  return { calls, request(target, _options, callback) {
    calls.push(String(target));
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () => queueMicrotask(() => {
      const res = new PassThrough();
      res.statusCode = status; res.headers = { 'content-type': 'application/json;charset=utf-8' };
      callback(res);
      res.end(JSON.stringify(value));
    });
    return req;
  } };
}

test('a live SmartRecruiters posting is scored from its own API record', async () => {
  const t = smartTransport(smartPosting);
  const snapshot = await fetchPostingSnapshot(smartUrl, t);
  assert.deepEqual(t.calls, ['https://api.smartrecruiters.com/v1/companies/ExampleCo2/postings/744000111111111']);
  assert.deepEqual([snapshot.url, snapshot.title, snapshot.company], [smartUrl, 'Platform Engineer', 'Example Co']);
  const jd = JSON.parse(snapshot.text);
  assert.match(jd.description, /synthetic delivery platform[\s\S]*Qualifications[\s\S]*Kubernetes/);
  assert.deepEqual(jd.location, smartPosting.location);
  assert.equal(snapshot.text.includes('Synthetic Recruiter'), false);
});

test('a SmartRecruiters posting that is inactive, unstated, thin, mismatched or unreachable is refused', async () => {
  const ad = (html) => ({ jobAd: { sections: { jobDescription: { text: html } } } });
  for (const change of [{ active: false }, { active: undefined }, { id: '1' }, { name: '' }, ad('<p>Soon</p>'), { jobAd: null },
    { company: { name: 'Other', identifier: 'Other' } }, ad(smartPosting.jobAd.sections.jobDescription.text + ' This position is closed and no longer accepting applications.')])
    await assert.rejects(fetchPostingSnapshot(smartUrl, smartTransport({ ...smartPosting, ...change })), /smartrecruiters_detail/);
  await assert.rejects(fetchPostingSnapshot(smartUrl, smartTransport(null)), /smartrecruiters_detail/);
  await assert.rejects(fetchPostingSnapshot(smartUrl, smartTransport(smartPosting, 404)), /http_status/);
});

// A Rippling record does not say whether it is open; the employer's board does.
const ripplingId = '43c8b8ab-0000-4351-8a7b-446070e60001';
const ripplingUrl = `https://ats.rippling.com/example/jobs/${ripplingId}`;
const ripplingDetail = { uuid: ripplingId, name: 'Platform Engineer', companyName: 'Example Co', workLocations: ['Austin, TX'],
  createdOn: '2026-12-30T10:00:00-07:00', employmentType: { label: 'SALARIED_FT', id: 'Salaried, full-time' }, activeJobApplication: { secretForm: true },
  description: { company: '<p>Synthetic employer.</p>', role: '<p>' + 'Build and run the synthetic delivery platform. '.repeat(8) + '</p>' } };
const ripplingItem = { id: ripplingId, name: 'Platform Engineer', url: ripplingUrl };
function ripplingTransport(detail = ripplingDetail, items = [ripplingItem]) {
  const calls = [];
  return { calls, request(target, options, callback) {
    calls.push(String(target));
    return smartTransport(String(target).includes('/jobs?') ? { items } : detail).request(target, options, callback);
  } };
}

test('a Rippling posting on its employer board is scored from its own record', async () => {
  for (const link of [ripplingUrl, ripplingUrl.replace('/example/', '/en-GB/example/')]) {
    const t = ripplingTransport();
    const snapshot = await fetchPostingSnapshot(link, t);
    assert.deepEqual(t.calls, ['https://ats.rippling.com/api/v2/board/example/jobs?page=0&pageSize=1000', `https://ats.rippling.com/api/v2/board/example/jobs/${ripplingId}`]);
    assert.deepEqual([snapshot.url, snapshot.title, snapshot.company], [link, 'Platform Engineer', 'Example Co']);
    const jd = JSON.parse(snapshot.text);
    assert.deepEqual([jd.workLocations, jd.employmentType], [['Austin, TX'], 'Salaried, full-time']);
    assert.match(jd.description, /synthetic delivery platform[\s\S]*Synthetic employer/);
    assert.equal(snapshot.text.includes('secretForm'), false);
  }
});

test('a Rippling posting that is off the board, thin, closed or mismatched is refused', async () => {
  for (const items of [[], null, [{ ...ripplingItem, name: 'Other' }], [{ ...ripplingItem, url: ripplingUrl.replace('example', 'other') }]])
    await assert.rejects(fetchPostingSnapshot(ripplingUrl, ripplingTransport(ripplingDetail, items)), /rippling_detail/);
  for (const change of [{ uuid: 'x' }, { name: '' }, { companyName: '' }, { description: null }, { description: { role: '<p>Soon</p>' } },
    { description: { role: ripplingDetail.description.role + ' This position is closed and no longer accepting applications.' } }])
    await assert.rejects(fetchPostingSnapshot(ripplingUrl, ripplingTransport({ ...ripplingDetail, ...change })), /rippling_detail/);
});
