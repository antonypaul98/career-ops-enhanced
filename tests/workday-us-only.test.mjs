// US-only must keep a Workday role open in a US city even when the board prints
// only "2 Locations" or gives no place. Synthetic postings and boards only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';
import { usLocationVerdict } from '../lib/offer-qualification.mjs';
import { matchesQualificationFilter } from '../lib/explore-qualifier.mjs';

const link = (place) => `https://acme.wd1.myworkdayjobs.com/careers/job/${place}/Engineer_R1`;

test('a location count falls back to the place in the Workday link', () => {
  for (const place of ['Reston-VA', 'USA---El-Segundo-CA', 'US-CA-Santa-Clara', 'San-Jose-CA', 'Austin', 'Remote---USA', 'Dublin-OH']) {
    for (const shown of ['2 Locations', '1 Location', '', undefined]) assert.equal(usLocationVerdict(shown, link(place)), 'us', `${shown} ${place}`);
  }
  for (const place of ['Hyderabad-Telangana-India', 'Bengaluru-IN', 'Berlin-DE', 'Toronto-ON-CA', 'Waterloo-ON-CA', 'Remote-IN', 'Remote', 'Tokyo']) {
    assert.notEqual(usLocationVerdict('5 Locations', link(place)), 'us', place);
  }
});

test('a place copied from the link without its comma is still read', () => {
  assert.equal(usLocationVerdict('Reston VA', link('Reston-VA')), 'us');
  assert.equal(usLocationVerdict('Berlin DE', link('Berlin-DE')), 'non_us');
});

test('the link never overrules a stated place, and only Workday links count', () => {
  for (const shown of ['London', 'Pune, India', 'Remote', 'Worldwide']) assert.notEqual(usLocationVerdict(shown, link('Reston-VA')), 'us', shown);
  for (const url of ['https://acme.wd1.myworkdayjobs.com/careers/job/Engineer-Reston-VA_R1', 'https://boards.greenhouse.io/acme/job/Reston-VA/1',
    'https://myworkdayjobs.com.evil.example/c/job/Reston-VA/E_R1', 'http://acme.wd1.myworkdayjobs.com/c/job/Reston-VA/E_R1', 'not a url', '', null, undefined]) {
    assert.equal(usLocationVerdict('2 Locations', url), 'unknown', String(url));
  }
});

test('places joined with a middle dot are judged one by one', () => {
  for (const location of ['Reston, VA · London', 'Dublin · Reston, VA']) assert.equal(matchesQualificationFilter({ location }, { us_only: true }), true, location);
  for (const location of ['London · Dublin', 'Remote - Poland · Remote - Romania']) assert.equal(matchesQualificationFilter({ location }, { us_only: true }), false, location);
});

test('a saved US-only scan keeps Workday roles open in a US city', { skip: !existsSync(path.join(ROOT, 'web/src')) }, async () => {
  const { executeJob } = await import('../web/scripts/scheduled-jobs-runner.mjs');
  const root = mkdtempSync(path.join(tmpdir(), 'workday-us-'));
  try {
    mkdirSync(path.join(root, 'data'), { recursive: true });
    writeFileSync(path.join(root, 'data/pipeline.md'), '# Pipeline\n\n## Pending\n');
    writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\ntracked_companies:\n  - name: Acme Freight\n    careers_url: https://acmefreight.wd1.myworkdayjobs.com/careers\n');
    // R1's detail record is missing, R2's lists two places, R3 states no place,
    // R5's lists a US city and a place that names its foreign country.
    writeFileSync(path.join(root, 'stub.mjs'), `
const post = (id, place, locationsText) => ({ title: 'Platform Engineer ' + id, externalPath: '/job/' + place + '/Platform-Engineer_R' + id, locationsText, postedOn: 'Posted Today' });
const jobPostings = [post(1, 'Reston-VA', '2 Locations'), post(2, 'London', '2 Locations'), post(3, 'Herndon-VA'), post(4, 'Pune-India', '3 Locations'), post(5, 'London-United-Kingdom', '2 Locations')];
globalThis.fetch = async (raw) => {
  const url = new URL(raw);
  if (url.hostname !== 'acmefreight.wd1.myworkdayjobs.com') throw new Error('unexpected host ' + url.hostname);
  if (url.pathname.endsWith('/jobs')) return Response.json({ total: jobPostings.length, jobPostings });
  if (url.pathname.endsWith('_R2')) return Response.json({ jobPostingInfo: { location: 'London', additionalLocations: ['Reston, VA'] } });
  if (url.pathname.endsWith('_R5')) return Response.json({ jobPostingInfo: { location: 'London, United Kingdom', additionalLocations: ['New York, NY'] } });
  return new Response('', { status: 404 });
};`);
    const result = executeJob(root, { id: '11111111-1111-4111-8111-111111111111', engine: 'portals', filters: {} }, {
      spawnFn: (bin, args, options) => spawnSync(bin, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, ...args],
        { ...options, timeout: 60_000, env: { ...options.env, CAREER_OPS_TRACKER: '', CAREER_OPS_PIPELINE: '', CAREER_OPS_SCAN_HISTORY: '' } }),
    });
    assert.equal(result.state, 'success', result.message);
    const saved = [...readFileSync(path.join(root, 'data/pipeline.md'), 'utf8').matchAll(/Platform-Engineer_R(\d+)/g)].map((m) => Number(m[1]));
    assert.deepEqual(saved.sort(), [1, 2, 3, 5]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
