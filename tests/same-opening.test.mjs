// One opening listed on two hiring systems must reach the inbox once, and different
// openings must never be merged. Synthetic postings only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';
import { createCopyCheck, openingKey } from '../lib/same-opening.mjs';
import { dropCrossSourceCopies } from '../scan-ats-full.mjs';

const offer = (source, over = {}) => ({ source: `${source}-full`, company: 'Acme', title: 'Platform Engineer', location: 'Austin, TX', ...over });
const at = (location) => openingKey(offer('x', { location }));

test('the same US place is recognised however the board writes it', () => {
  for (const same of ['Austin, TX, United States', 'US-TX-Austin', 'USA - TX - Austin', 'Austin, Texas', 'Austin TX', 'Austin, TX 78701', 'Austin, TX · Hybrid']) assert.equal(at(same), at('Austin, TX'), same);
  for (const same of ['US-NY-New York', 'New York, New York, United States', 'New York City, NY']) assert.equal(at(same), at('New York, NY'), same);
  assert.equal(at('Washington, D.C.'), at('Washington, DC, USA'));
  assert.equal(at('Dallas, TX | Austin, TX'), at('Austin, TX; Dallas, TX'));
});

test('a place that cannot be read with certainty is never matched', () => {
  for (const unclear of ['', null, undefined, 7, '2 Locations', 'Remote', 'Remote, US', 'United States', 'Texas', 'Austin', 'Austin, TX; 3 more']) assert.equal(at(unclear), null, String(unclear));
});

test('different openings stay apart', () => {
  const base = openingKey(offer('x'));
  for (const over of [{ location: 'Austin, MN' }, { location: 'Austin, TX; Dallas, TX' }, { location: 'Austin, TX, Remote' }, { title: 'Senior Platform Engineer' }, { company: 'Acme Labs' }]) assert.notEqual(openingKey(offer('x', over)), base, JSON.stringify(over));
  const [c, cpp, sharp] = ['C Engineer', 'C++ Engineer', 'C# Engineer'].map((title) => openingKey(offer('x', { title })));
  assert.equal(new Set([c, cpp, sharp]).size, 3);
  assert.equal(openingKey(offer('x', { company: 'Acme, Inc.', title: 'Platform  Engineer' })), base);
});

test('only a copy from another source is dropped', () => {
  const isCopy = createCopyCheck();
  // One board listing a title twice usually means two requisitions.
  assert.deepEqual(['workday', 'workday', 'icims', 'icims', 'workday'].map((s) => isCopy(offer(s))), [false, false, true, true, false]);
  assert.equal(isCopy(offer('icims', { location: 'Dallas, TX' })), false);
});

test('a role saved by a recent sweep hides its copy, an old or unsaved one does not', () => {
  const row = (date, portal, status = 'added') => `https://x.example/1\t${date}\t${portal}\tPlatform Engineer\tAcme\t${status}\tAustin, TX`;
  const left = (history) => dropCrossSourceCopies([offer('icims')], history, '2026-12-31').length;
  assert.equal(left(row('2026-12-20', 'workday-full')), 0);
  assert.equal(left(row('2026-12-20', 'icims-full')), 1);
  assert.equal(left(row('2026-11-01', 'workday-full')), 1);
  assert.equal(left(row('2026-12-20', 'workday-full', 'skipped_expired')), 1);
  assert.equal(left(row('2026-12-20', 'some-aggregator')), 1);
  assert.equal(left('url\tfirst_seen\nbroken'), 1);
});

const skip = !existsSync(path.join(ROOT, 'web/src'));

test('the dashboard uses the same rule', { skip }, () => {
  const read = (file) => readFileSync(path.join(ROOT, file), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(read('web/src/lib/same-opening.mjs'), read('lib/same-opening.mjs'));
});

test('scheduled scans save a role listed on Workday and SmartRecruiters once', { skip }, async () => {
  const { buildScanCommand } = await import('../web/scripts/scheduled-jobs-runner.mjs');
  const root = mkdtempSync(path.join(tmpdir(), 'same-opening-'));
  try {
    mkdirSync(path.join(root, 'data'), { recursive: true });
    // full_time proves the order: Workday's copy of "Data Engineer" states no
    // employment type and is filtered out, so it must not hide the other copy.
    writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\nqualification_filter:\n  us_only: true\n  employment_types: [full_time]\n');
    writeFileSync(path.join(root, 'stub.mjs'), `
const wd = (id, title, type) => ({ title, externalPath: '/job/Austin-TX/' + title.replaceAll(' ', '-') + '_R' + id, locationsText: 'US - TX - Austin', postedOn: 'Posted Today', ...(type ? { timeType: type } : {}) });
const sr = (id, name, city = 'Austin') => ({ id, name, releasedDate: new Date(Date.now() - 864e5).toISOString(), location: { city, region: 'TX', country: 'us' }, typeOfEmployment: { label: 'Full-time' } });
globalThis.fetch = async (raw) => {
  const url = new URL(raw);
  if (url.hostname === 'raw.githubusercontent.com') return Response.json([]);
  if (url.hostname === 'visa.wd5.myworkdayjobs.com') {
    if (!url.pathname.endsWith('/jobs')) return new Response('', { status: 404 });
    const jobPostings = [wd(1, 'Platform Engineer', 'Full time'), wd(2, 'Platform Engineer', 'Full time'), wd(3, 'Data Engineer')];
    return Response.json({ total: jobPostings.length, jobPostings });
  }
  if (url.pathname === '/v1/companies/Visa/postings') return Response.json({ totalFound: 3, content: [sr('7', 'Platform Engineer'), sr('8', 'Data Engineer'), sr('9', 'Platform Engineer', 'Dallas')] });
  throw new TypeError('fetch failed');
};`);
    const scan = (ats) => {
      const { script, args } = buildScanCommand({ id: 'daily', engine: 'full', filters: { ats, usOnly: true, sinceDays: 7, limitPerAts: 50 } });
      const out = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, path.join(ROOT, script), ...args], {
        cwd: ROOT, encoding: 'utf8', timeout: 60_000,
        env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_PORTALS: path.join(root, 'portals.yml'), CAREER_OPS_TRACKER: '', CAREER_OPS_PIPELINE: '', CAREER_OPS_SCAN_HISTORY: '' },
      });
      assert.equal(out.status, 0, out.stderr);
      const result = JSON.parse(out.stdout);
      return { copies: result.postingsDroppedCopies, kept: result.offers.map((o) => `${o.source} ${o.title} ${o.location}`).sort(), log: out.stderr };
    };
    const both = scan(['workday', 'smartrecruiters']);
    assert.deepEqual(both.kept, [
      'smartrecruiters-full Data Engineer Austin, TX, United States',
      'smartrecruiters-full Platform Engineer Dallas, TX, United States',
      'workday-full Platform Engineer US - TX - Austin',
      'workday-full Platform Engineer US - TX - Austin',
    ], both.log);
    assert.equal(both.copies, 1);
    // The copy has its own link, so the next scan meets it as an unseen one.
    const next = scan(['smartrecruiters']);
    assert.deepEqual([next.kept, next.copies], [[], 1], next.log);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
