// A clean install has no data/applications.md. The first evaluation was written
// to batch/tracker-additions/, merge-tracker.mjs answered "Nothing to merge
// into" with exit 0, and every caller (the dashboard included) then reported the
// job as saved although it was in no tracker.
//
// Run:  node --test tests/merge-tracker-first-run.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TSV = [
  'num\tdate\tcompany\trole\tstatus\tscore\tpdf\treport\tnotes\turl',
  '001\t2026-01-05\tExample Co\tPlatform Engineer\tEvaluated\t4.2/5\t❌\t[001](reports/001-example-co-2026-01-05.md)\tsynthetic\thttps://jobs.example.com/1',
  '',
].join('\n');

function install(t, { pending = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'career-ops-first-merge-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const additions = join(root, 'batch', 'tracker-additions');
  mkdirSync(additions, { recursive: true });
  mkdirSync(join(root, 'reports'));
  writeFileSync(join(root, 'reports', '001-example-co-2026-01-05.md'), '# Synthetic\n\n**URL:** https://jobs.example.com/1\n');
  if (pending) writeFileSync(join(additions, '001-example-co.tsv'), TSV);
  const run = (script, args = [], env = {}) => {
    const r = spawnSync(process.execPath, [join(ROOT, script), ...args], {
      cwd: root, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_DATA_DIR: '', CAREER_OPS_TRACKER: '', CAREER_OPS_ADDITIONS: '', CAREER_OPS_BATCH_STATE: '', ...env },
    });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const waiting = () => readdirSync(additions).filter((f) => f.endsWith('.tsv'));
  return { root, run, waiting, tracker: join(root, 'data', 'applications.md') };
}

test('the first evaluation starts the tracker and lands in it', (t) => {
  const f = install(t);
  const r = f.run('merge-tracker.mjs');
  assert.equal(r.code, 0, r.out);
  const md = readFileSync(f.tracker, 'utf8');
  assert.match(md, /^# Applications Tracker\n\n\| # \| Date \| Company \|/);
  assert.match(md, /\| 1 \| 2026-01-05 \| Example Co \| Platform Engineer \| 4\.2\/5 \| Evaluated \|.*\(\.\.\/reports\/001-example-co-2026-01-05\.md\).*https:\/\/jobs\.example\.com\/1 \|/);
  assert.equal(existsSync(join(f.root, 'applications.md')), false, 'the legacy root path must not be created');
  assert.deepEqual(f.waiting(), []);
});

test('the new tracker works with the next writer and the next merge', (t) => {
  const f = install(t);
  f.run('merge-tracker.mjs');
  const status = f.run('set-status.mjs', ['--row', '1', 'Interview', '--json']);
  assert.equal(status.code, 0, status.out);
  writeFileSync(join(f.root, 'batch', 'tracker-additions', '002-second.tsv'),
    TSV.replaceAll('001', '002').replaceAll('Example Co', 'Second Co').replaceAll('/1', '/2'));
  const again = f.run('merge-tracker.mjs');
  assert.equal(again.code, 0, again.out);
  const md = readFileSync(f.tracker, 'utf8');
  assert.match(md, /Example Co .*\| Interview \|/);
  assert.match(md, /Second Co/);
  assert.equal(md.match(/^# Applications Tracker$/gm).length, 1);
});

test('nothing pending, a dry run and a migration leave no tracker behind', (t) => {
  const empty = install(t, { pending: false });
  assert.equal(empty.run('merge-tracker.mjs').code, 0);
  assert.equal(existsSync(empty.tracker), false);

  const f = install(t);
  for (const flag of ['--dry-run', '--migrate', '--migrate-via', '--backfill-urls']) {
    const r = f.run('merge-tracker.mjs', [flag]);
    assert.equal(r.code, 0, r.out);
    assert.equal(existsSync(f.tracker), false, flag);
    assert.deepEqual(f.waiting(), ['001-example-co.tsv'], flag);
  }
});

test('a tracker kept in a folder that is gone is not replaced by an empty one', (t) => {
  const f = install(t);
  const away = join(f.root, 'unmounted', 'applications.md');
  const r = f.run('merge-tracker.mjs', [], { CAREER_OPS_TRACKER: away });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /cannot be reached/);
  assert.equal(existsSync(dirname(away)), false);
  assert.deepEqual(f.waiting(), ['001-example-co.tsv']);
});

test('a tracker link whose target is gone is not replaced by an empty one', { skip: process.platform === 'win32' && 'file links need extra rights on Windows' }, (t) => {
  const f = install(t);
  mkdirSync(join(f.root, 'data'), { recursive: true });
  symlinkSync(join(f.root, 'unmounted', 'applications.md'), f.tracker);
  const r = f.run('merge-tracker.mjs');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /cannot be reached/);
  assert.equal(existsSync(f.tracker), false);
  assert.deepEqual(f.waiting(), ['001-example-co.tsv']);
});

test('a tracker kept at the legacy root path is still the one used', (t) => {
  const f = install(t);
  const legacy = join(f.root, 'applications.md');
  writeFileSync(legacy, '# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|---|---|---|---|---|---|---|---|\n');
  const r = f.run('merge-tracker.mjs');
  assert.equal(r.code, 0, r.out);
  assert.match(readFileSync(legacy, 'utf8'), /Example Co/);
  assert.equal(existsSync(f.tracker), false);
});
