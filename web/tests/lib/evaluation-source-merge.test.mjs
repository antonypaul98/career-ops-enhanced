import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireTrackerLock } from '../../../tracker-utils.mjs';
import { captureEvaluationSources } from '../../src/lib/evaluation-source-snapshot.mjs';
import { persistEvaluation } from '../../src/lib/evaluation-persist.mjs';

const core = fileURLToPath(new URL('../../../', import.meta.url));
const mergeScript = path.join(core, 'merge-tracker.mjs');
const payload = { company: 'Synthetic Co', role: 'Engineer', score: 2.5,
  note: 'Synthetic fixture only', postingUrl: 'https://example.com/jobs/1',
  reportMarkdown: '# Evaluation: Synthetic Co\n\n**URL:** https://example.com/jobs/1\n' };

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'evaluation-source-merge-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const dir of ['data', 'modes', 'batch/tracker-additions']) fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.writeFileSync(path.join(root, 'cv.md'), 'Synthetic candidate facts.\n');
  fs.writeFileSync(path.join(root, 'modes/oferta.md'), 'Synthetic evaluation rules.\n');
  const tracker = path.join(root, 'data/applications.md');
  const original = '| # | Date | Company | Role | Score | Status | PDF | Report | Notes | URL |\n' +
    '|---|---|---|---|---|---|---|---|---|---|\n';
  fs.writeFileSync(tracker, original);
  const lockPath = path.join(root, 'career-ops-merge-tracker-fixture.lock');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^CAREER_OPS_/.test(key)));
  Object.assign(env, { CAREER_OPS_ROOT: root, CAREER_OPS_TRACKER_LOCK: lockPath,
    CAREER_OPS_TRACKER_LOCK_TIMEOUT_MS: '5000' });
  const addition = path.join(root, 'batch/tracker-additions/901-synthetic-co.tsv');
  return { root, tracker, original, lockPath, env, addition, guard: addition + '.sources.json',
    report: path.join(root, 'reports/901-synthetic-co-2026-11-28.md'),
    input: { root, payload, today: '2026-11-28', sourceSnapshot: captureEvaluationSources(root) },
    mutate: () => fs.appendFileSync(path.join(root, 'cv.md'), 'Changed PRIVATE_SYNTHETIC_FACT.\n') };
}
const reservation = { reserveFn: async () => ({ num: '901', release: async () => {} }) };
function merge(f) {
  return spawnSync(process.execPath, [mergeScript], { cwd: core, env: f.env, encoding: 'utf8', timeout: 10_000 });
}
async function queue(f) {
  await assert.rejects(persistEvaluation(f.input, { ...reservation,
    mergeFn: async () => { throw Error('Synthetic recoverable merge failure'); } }), /recoverable merge failure/);
}

test('source edit during real tracker-lock wait refuses publication and cannot replay', { timeout: 15_000 }, async t => {
  const f = fixture(t);
  const lock = await acquireTrackerLock(f.lockPath, { tracker: f.tracker });
  t.after(() => lock.release());
  let launched;
  const started = new Promise(resolve => { launched = resolve; });
  let mergeOutput = '';
  const pending = persistEvaluation(f.input, { ...reservation,
    spawnFn(bin, _args, options) {
      const child = spawn(bin, [mergeScript], { ...options, env: f.env });
      child.stdout.on('data', chunk => { mergeOutput += chunk; });
      child.once('spawn', launched);
      return child;
    } });
  const rejected = assert.rejects(pending, { code: 'EVALUATION_SOURCES_CHANGED' });
  await started;
  await delay(300);
  assert.equal(fs.readFileSync(f.tracker, 'utf8'), f.original);
  f.mutate();
  lock.release();
  await rejected;
  assert.match(mergeOutput, /wait_ms=[1-9]\d*/);
  assert.equal(fs.readFileSync(f.tracker, 'utf8'), f.original);
  for (const file of [f.report, f.addition, f.guard]) assert.equal(fs.existsSync(file), false);
  const retry = merge(f);
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(fs.readFileSync(f.tracker, 'utf8'), f.original);
});

test('ordinary core merger cannot replay a stale guarded addition from a failed run', async t => {
  const f = fixture(t);
  await queue(f);
  // Windows stat reports writable files as 0666; those bits do not describe NTFS ACLs.
  // The writer still requests 0600; content and integrity checks run on every OS.
  assert.equal(fs.statSync(f.guard).mode & 0o777, process.platform === 'win32' ? 0o666 : 0o600);
  assert.ok(!fs.readFileSync(f.guard, 'utf8').includes('Synthetic candidate facts.'));
  f.mutate();
  for (let retry = 0; retry < 2; retry++) {
    const result = merge(f);
    assert.equal(result.status, 65, result.stderr);
    assert.match(result.stderr, /^EVALUATION_SOURCES_CHANGED:/m);
    assert.ok(!result.stderr.includes('PRIVATE_SYNTHETIC_FACT'));
    assert.equal(fs.readFileSync(f.tracker, 'utf8'), f.original);
    assert.ok(fs.existsSync(f.addition), 'stale pending artifact is retained but cannot merge');
  }
});

for (const damage of ['missing', 'addition-edited', 'outside-root', 'wrong-root']) {
  test(`guarded additions fail closed when their source guard is ${damage}`, async t => {
    const f = fixture(t);
    await queue(f);
    if (damage === 'missing') fs.unlinkSync(f.guard);
    else if (damage === 'addition-edited') fs.appendFileSync(f.addition, '\n');
    else {
      const guard = JSON.parse(fs.readFileSync(f.guard, 'utf8'));
      if (damage === 'outside-root') guard.snapshot.entries[0].path = '../outside-candidate.md';
      else guard.snapshot.root = path.dirname(f.root);
      fs.writeFileSync(f.guard, JSON.stringify(guard));
    }
    const result = merge(f);
    assert.equal(result.status, 65, result.stderr);
    assert.equal(fs.readFileSync(f.tracker, 'utf8'), f.original);
  });
}

test('current guarded and legacy additions merge together and archive the private guard', async t => {
  const f = fixture(t);
  await queue(f);
  fs.writeFileSync(path.join(f.root, 'batch/tracker-additions/902-legacy.tsv'),
    '902\t2026-11-28\tLegacy Company\tAnalyst\tEvaluated\t3/5\t❌\t—\tSynthetic legacy\n');
  fs.writeFileSync(path.join(f.root, 'batch/tracker-additions/903-legacy-name.tsv'),
    '903\t2026-11-28\tevaluation_sources\tAnalyst\tEvaluated\t3/5\t❌\t—\tSynthetic legacy name\n');
  const result = merge(f);
  assert.equal(result.status, 0, result.stderr);
  const tracker = fs.readFileSync(f.tracker, 'utf8');
  assert.ok(tracker.includes('Synthetic Co') && tracker.includes('Legacy Company'));
  assert.ok(tracker.includes('Synthetic legacy name'));
  assert.ok(!tracker.includes('fingerprint'));
  assert.equal(tracker.split('\n')[0].includes('evaluation_sources'), false);
  assert.ok(fs.existsSync(path.join(path.dirname(f.guard), 'merged', path.basename(f.guard))));
  assert.equal(fs.existsSync(f.guard), false);
});

test('late source failure preserves a report already committed by another merger', async t => {
  const f = fixture(t);
  await assert.rejects(persistEvaluation(f.input, { ...reservation,
    beforeMergeFn: async () => {
      const other = merge(f);
      assert.equal(other.status, 0, other.stderr);
      f.mutate();
    },
    mergeFn: async () => assert.fail('Late stale caller must not launch another merge'),
  }), { code: 'EVALUATION_SOURCES_CHANGED' });
  assert.ok(fs.readFileSync(f.tracker, 'utf8').includes('Synthetic Co'));
  assert.ok(fs.existsSync(f.report), 'another committed tracker row must retain its report');
});

// Runs the real core merger for persistEvaluation's own merge step.
const realMerge = f => ({ spawnFn: (bin, _args, options) => spawn(bin, [mergeScript], { ...options, env: f.env }) });

test('the first evaluation on a clean install is in the tracker when it is reported saved', async t => {
  const f = fixture(t);
  fs.unlinkSync(f.tracker);
  await persistEvaluation(f.input, { ...reservation, ...realMerge(f) });
  assert.match(fs.readFileSync(f.tracker, 'utf8'), /\| Synthetic Co \| Engineer \| 2\.5\/5 \| Evaluated \|/);
  assert.equal(fs.existsSync(f.addition), false);
});

test('a leftover from before a CV edit does not block the next evaluation', async t => {
  const f = fixture(t);
  await queue(f);
  f.mutate();
  const next = { ...f.input, sourceSnapshot: captureEvaluationSources(f.root),
    payload: { ...payload, company: 'Later Co', postingUrl: 'https://example.com/jobs/2' } };
  await persistEvaluation(next, { reserveFn: async () => ({ num: '902', release: async () => {} }), ...realMerge(f) });
  const tracker = fs.readFileSync(f.tracker, 'utf8');
  assert.ok(tracker.includes('Later Co'));
  assert.ok(!tracker.includes('Synthetic Co'), 'the stale evaluation must still not merge');
  assert.ok(fs.existsSync(f.addition), 'it stays pending, where it can be seen');
  const alone = merge(f);
  assert.equal(alone.status, 65, alone.stderr);
});

test('an evaluation held back while another one merges is not reported as saved', async t => {
  const f = fixture(t);
  const legacy = path.join(f.root, 'batch/tracker-additions/902-legacy.tsv');
  await assert.rejects(persistEvaluation(f.input, { ...reservation,
    spawnFn(bin, _args, options) {
      fs.writeFileSync(legacy, '902\t2026-11-28\tLegacy Company\tAnalyst\tEvaluated\t3/5\t❌\t—\tSynthetic legacy\n');
      f.mutate();
      return spawn(bin, [mergeScript], { ...options, env: f.env });
    } }), { code: 'EVALUATION_SOURCES_CHANGED' });
  const tracker = fs.readFileSync(f.tracker, 'utf8');
  assert.ok(tracker.includes('Legacy Company') && !tracker.includes('Synthetic Co'));
  for (const file of [f.report, f.addition, f.guard]) assert.equal(fs.existsSync(file), false);
});

test('a merge that leaves the evaluation pending is not reported as saved', async t => {
  const f = fixture(t);
  await assert.rejects(persistEvaluation(f.input, { ...reservation,
    spawnFn: (bin, _args, options) => spawn(bin, ['-e', ''], { ...options, env: f.env }) }), /tracker was not updated/);
  assert.ok(fs.existsSync(f.report) && fs.existsSync(f.addition), 'both are kept for a retry');
});
