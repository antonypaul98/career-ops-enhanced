// SmartRecruiters has no public company directory, so its source is the reviewed
// employers. Runs the real scheduler command and sweep with fetch stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';
import { parseSmartRecruitersResponse } from '../providers/smartrecruiters.mjs';
import { loadReviewedEmployers } from '../lib/reviewed-employers.mjs';

const skip = !existsSync(path.join(ROOT, 'web/src'));
const rows = loadReviewedEmployers().smartrecruiters;

test('a posting keeps its publish date, its spelled-out country and its own board link', () => {
  const parse = (row) => parseSmartRecruitersResponse({ content: [{ id: '7', name: 'SRE', ...row }] }, 'Example Co', 'ExampleCo2')[0];
  assert.equal(parse({ releasedDate: '2026-12-30T10:00:00.000Z' }).postedAt, Date.parse('2026-12-30T10:00:00.000Z'));
  for (const releasedDate of [undefined, null, 'soon', 5]) assert.equal('postedAt' in parse({ releasedDate }), false);
  assert.equal(parse({ location: { city: 'Pune', region: 'MH', country: 'in' } }).location, 'Pune, MH, India');
  assert.equal(parse({ location: { city: 'Austin', region: 'TX', country: 'us', remote: true } }).location, 'Austin, TX, United States, Remote');
  for (const fullLocation of ['Sandy, UT, United States', 'San Jose, CA, USA']) assert.equal(parse({ location: { fullLocation, country: 'us' } }).location, fullLocation);
  assert.equal(parse({ location: { fullLocation: 'Berlin, DE', country: 'de' } }).location, 'Berlin, DE, Germany');
  assert.equal(parse({}).url, 'https://jobs.smartrecruiters.com/ExampleCo2/7-sre');
});

function sandbox() {
  const root = mkdtempSync(path.join(tmpdir(), 'smartrecruiters-sweep-'));
  mkdirSync(path.join(root, 'data'), { recursive: true });
  writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\nqualification_filter:\n  us_only: true\n  employment_types: [full_time]\n');
  writeFileSync(path.join(root, 'stub.mjs'), `
const ago = (n) => new Date(Date.now() - n * 864e5).toISOString();
const us = { city: 'Austin', region: 'TX', country: 'us' };
const full = { label: 'Full-time' };
const jobs = [
  { id: '1', name: 'Platform Engineer fresh', releasedDate: ago(1), location: us, typeOfEmployment: full },
  { id: '2', name: 'Platform Engineer old', releasedDate: ago(90), location: us, typeOfEmployment: full },
  { id: '3', name: 'Platform Engineer abroad', releasedDate: ago(1), location: { city: 'Pune', region: 'MH', country: 'in' }, typeOfEmployment: full },
  { id: '4', name: 'Platform Engineer part-time', releasedDate: ago(1), location: us, typeOfEmployment: { label: 'Part-time' } },
];
globalThis.fetch = async (raw) => {
  const url = new URL(raw);
  const board = url.hostname === 'api.smartrecruiters.com' && url.pathname.match(/^\\/v1\\/companies\\/([^/]+)\\/postings$/)?.[1];
  if (!board) throw new Error('unexpected request ' + raw);
  if (board === process.env.STUB_DOWN) throw new TypeError('fetch failed');
  const content = board === process.env.STUB_JOBS ? jobs : board === process.env.STUB_EMPTY ? [] : [{ id: '9', name: 'Barista', releasedDate: ago(1), location: us }];
  return Response.json({ totalFound: content.length, content });
};`);
  return root;
}

function run(root, script, args, env = {}) {
  const out = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, path.join(ROOT, script), ...args], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_PORTALS: path.join(root, 'portals.yml'), CAREER_OPS_TRACKER: '', ...env },
  });
  assert.equal(out.status, 0, out.stderr);
  return JSON.parse(out.stdout);
}

test('a scheduled scan reads every reviewed employer and keeps only fresh US roles', { skip }, async () => {
  const { buildScanCommand } = await import('../web/scripts/scheduled-jobs-runner.mjs');
  const root = sandbox();
  try {
    const { script, args } = buildScanCommand({ id: 'daily', engine: 'full', filters: { ats: ['smartrecruiters'], sinceDays: 7, limitPerAts: 50 } });
    const [withJobs, down, empty] = rows;
    const result = run(root, script, args, { STUB_JOBS: withJobs.board, STUB_DOWN: down.board, STUB_EMPTY: empty.board });
    assert.deepEqual(result.offers.map((o) => [o.company, o.title, o.location, o.url]), [
      [withJobs.name, 'Platform Engineer fresh', 'Austin, TX, United States', `https://jobs.smartrecruiters.com/${withJobs.board}/1-platform-engineer-fresh`],
    ]);
    // An account that no longer exists can answer with no postings at all.
    assert.equal(result.usEmployers.checked, rows.length);
    assert.deepEqual([...result.usEmployers.noAnswer].sort(), [down.name, empty.name].sort());
    assert.deepEqual([result.companiesScanned, result.capHit, result.datasetStatus.smartrecruiters], [rows.length, false, 'ok']);
    assert.ok(readFileSync(path.join(root, 'data/pipeline.md'), 'utf8').includes(withJobs.name));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('without the US-only choice the source still has its employers, whatever the limit', () => {
  const root = sandbox();
  try {
    const result = run(root, 'scan-ats-full.mjs', ['--ats', 'smartrecruiters', '--limit', '3', '--dry-run', '--json']);
    assert.deepEqual([result.companiesScanned, result.companiesAvailable, result.capHit], [rows.length, rows.length, false]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
