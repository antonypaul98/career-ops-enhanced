// What the dashboard shows about each job source must come from real sweeps, so
// the scanner runs here with fetch stubbed and the dashboard's reader reads it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';
import { loadReviewedEmployers } from '../lib/reviewed-employers.mjs';
import { foldSourceHealth, loadSourceHealth } from '../lib/source-health.mjs';

const skip = existsSync(path.join(ROOT, 'web/src')) ? false : 'web/ is not in this checkout';
const rows = loadReviewedEmployers().smartrecruiters;

function sandbox() {
  const root = mkdtempSync(path.join(tmpdir(), 'source-health-'));
  mkdirSync(path.join(root, 'data'));
  writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\n');
  writeFileSync(path.join(root, 'stub.mjs'), `
globalThis.fetch = async (raw) => {
  const board = new URL(raw).pathname.split('/')[3];
  if (process.env.STUB_DOWN === 'all' || board === process.env.STUB_DOWN) throw new TypeError('fetch failed');
  const job = (id, name) => ({ id, name, releasedDate: new Date().toISOString(), location: { city: 'Austin', region: 'TX', country: 'us' } });
  const content = board === ${JSON.stringify(rows[1].board)} ? [job('1', 'Platform Engineer'), job('2', 'Barista')] : [job('9', 'Barista')];
  return Response.json({ totalFound: content.length, content });
};`);
  return root;
}

function sweep(root, down = '', extra = []) {
  const out = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, path.join(ROOT, 'scan-ats-full.mjs'),
    '--ats', 'smartrecruiters', '--limit', '50', '--rotate', 'daily', '--us-employers', '--json', ...extra], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_PORTALS: path.join(root, 'portals.yml'), CAREER_OPS_TRACKER: '', STUB_DOWN: down },
  });
  assert.equal(out.status, 0, out.stderr);
}

test('sweeps record what each source and employer last answered, and the dashboard reads it', { skip }, async () => {
  const { readSourceHealth } = await import('../web/src/lib/source-health.mjs');
  const root = sandbox();
  const show = () => readSourceHealth(root);
  try {
    assert.deepEqual(show(), { sources: [], employers: { checked: 0, silent: [] }, portals: { checked: 0, silent: [] } });
    sweep(root, '', ['--dry-run']);
    assert.equal(existsSync(path.join(root, 'data/source-health.json')), false, 'a preview records nothing');

    sweep(root, rows[0].board);
    const [first] = show().sources;
    assert.deepEqual([first.read, first.failed, first.jobs, first.matched, first.failedRuns], [rows.length - 1, 1, rows.length, 1, 0]);
    assert.equal(first.lastReadAt, first.lastRunAt);
    assert.deepEqual(show().employers.silent.map((e) => [e.name, e.failures, e.lastReadAt]), [[rows[0].name, 1, null]]);

    sweep(root, 'all');
    const [second] = show().sources;
    assert.deepEqual([second.read, second.failed, second.failedRuns, second.lastReadAt], [0, rows.length, 1, first.lastReadAt]);
    const { checked, silent } = show().employers;
    assert.deepEqual([checked, silent.length, silent[0].name, silent[0].failures, silent[1].lastReadAt], [rows.length, rows.length, rows[0].name, 2, first.lastReadAt]);

    sweep(root);
    assert.deepEqual([show().employers.silent, show().sources[0].failedRuns], [[], 0]);
    assert.doesNotMatch(readFileSync(path.join(root, 'data/source-health.json'), 'utf8'), /Platform Engineer|Barista/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('an employer taken off the reviewed list stops being reported; a damaged file is not fatal', () => {
  const seen = (employers, reviewed) => ({ lever: { read: 1, failed: 0, jobs: 3, matched: 0, employers: new Map(employers), reviewed } });
  const one = foldSourceHealth({ sources: {}, employers: {} }, seen([['Old', null], ['Kept', 3]], ['Old', 'Kept']), '2027-01-01T00:00:00.000Z');
  const two = foldSourceHealth(one, seen([], ['Kept']), '2027-01-02T00:00:00.000Z');
  assert.deepEqual(Object.keys(two.employers), ['lever:Kept']);
  const root = mkdtempSync(path.join(tmpdir(), 'source-health-'));
  try {
    const file = path.join(root, 'h.json');
    writeFileSync(file, '{"version":1,"sources":[');
    assert.deepEqual(loadSourceHealth(file), { version: 1, sources: {}, employers: {} });
  } finally { rmSync(root, { recursive: true, force: true }); }
});
