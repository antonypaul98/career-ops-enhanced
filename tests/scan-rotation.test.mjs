// Successive capped sweeps must walk the whole company directory. The sweep
// tests run the real CLI against synthetic directories with fetch stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MAX_HOLDS, advanceRotation, boardAnswered, loadRotation, planRotation, saveRotation } from '../lib/scan-rotation.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const names = (n) => Array.from({ length: n }, (_, i) => `co${String(i).padStart(3, '0')}`);
const visit = (keys, position, limit, { completed, unanswered = [], isRetired } = {}) => {
  const plan = planRotation({ keys, position, limit, isRetired });
  const done = completed ?? plan.order.length;
  return { seen: plan.order.slice(0, done).map((i) => keys[i]), position: advanceRotation({ keys, plan, position, completed: done, unanswered: new Set(unanswered) }) };
};

test('successive runs cover every company once, then wrap around', () => {
  const keys = names(25);
  let position; const seen = [];
  for (let run = 0; run < 3; run++) { const r = visit(keys, position, 10); seen.push(...r.seen); position = r.position; }
  assert.deepEqual(seen, [...keys, ...keys.slice(0, 5)]);
  assert.deepEqual(visit(keys, position, 100).seen.length, 25, 'one run never visits a company twice');
});

test('an interrupted run continues at the first unfinished company', () => {
  const keys = names(30);
  const first = visit(keys, undefined, 10, { completed: 4 });
  assert.equal(visit(keys, first.position, 10).seen[0], 'co004');
  assert.equal(visit(keys, visit(keys, undefined, 10, { completed: 0 }).position, 10).seen[0], 'co000');
});

test('boards that gave no answer get one further try', () => {
  const keys = names(30);
  const first = visit(keys, undefined, 10, { unanswered: [2, 7] });
  const second = visit(keys, first.position, 10, { unanswered: [0] });
  assert.deepEqual(second.seen.slice(0, 3), ['co002', 'co007', 'co010']);
  assert.deepEqual(second.position.retry, []);
  assert.deepEqual(visit(keys, first.position, 10, { completed: 1 }).position.retry, ['co007'], 'an unfinished retry stays queued');
});

test('a run that mostly got no answer holds its place, but never forever', () => {
  const keys = names(30); const unanswered = names(10).map((_, i) => i);
  let position;
  for (let i = 0; i < MAX_HOLDS; i++) { position = visit(keys, position, 10, { unanswered }).position; assert.equal(position.next, 0); }
  position = visit(keys, position, 10, { unanswered }).position;
  assert.equal(position.next, 10);
  assert.equal(position.retry.length, 10);
});

test('the place survives companies being added to or removed from the directory', () => {
  const { position } = visit(names(30), undefined, 10);
  assert.equal(visit(['aaa', 'bbb', ...names(30)], position, 5).seen[0], 'co010');
  assert.equal(visit(names(30).filter((n) => !['co001', 'co010'].includes(n)), position, 5).seen[0], 'co011');
});

test('retired boards do not use up the limit', () => {
  const keys = names(30);
  const live = visit(keys, undefined, 5, { isRetired: (i) => i < 10 }).seen;
  assert.equal(live.at(-1), 'co014');
});

test('only a real reply from the board counts as an answer', () => {
  for (const status of [400, 403, 404, 410]) assert.equal(boardAnswered({ status }), true);
  for (const err of [{ status: 429 }, { status: 503 }, { status: 408 }, new TypeError('fetch failed'), undefined]) assert.equal(boardAnswered(err), false);
});

test('saved scans and sources keep separate places, and a damaged file starts over', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rotation-store-'));
  const file = path.join(dir, 'data', 'scan-rotation.json');
  try {
    saveRotation(file, 'a', { lever: { next: 5 } });
    saveRotation(file, 'a', { ashby: { next: 7 } });
    saveRotation(file, 'b', { lever: { next: 9 } });
    assert.deepEqual(loadRotation(file, 'a'), { lever: { next: 5 }, ashby: { next: 7 } });
    assert.deepEqual(loadRotation(file, 'b'), { lever: { next: 9 } });
    writeFileSync(file, '{');
    assert.deepEqual(loadRotation(file, 'a'), {});
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── the real scanner ────────────────────────────────────────────────

function sandbox(companies) {
  const root = mkdtempSync(path.join(tmpdir(), 'rotation-sweep-'));
  mkdirSync(path.join(root, 'data/cache/ats-companies'), { recursive: true });
  writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\n');
  writeFileSync(path.join(root, 'data/cache/ats-companies/lever.json'), JSON.stringify(companies));
  const stub = path.join(root, 'stub.mjs');
  writeFileSync(stub, `import { appendFileSync } from 'node:fs';
globalThis.fetch = async (url) => {
  const slug = new URL(url).pathname.split('/').filter(Boolean).pop();
  appendFileSync(${JSON.stringify(path.join(root, 'visited.log'))}, slug + '\\n');
  if (process.env.STUB_OFFLINE) throw new TypeError('fetch failed');
  if (slug === process.env.STUB_HANG) return new Promise(() => { setInterval(() => {}, 1000); });
  return new Response(JSON.stringify([{ id: slug, text: 'Platform Engineer', hostedUrl: 'https://jobs.lever.co/' + slug + '/1', createdAt: Date.now(), categories: { location: 'Austin, TX' } }]), { status: 200 });
};`);
  return root;
}

function sweep(root, { args = [], env = {}, stopWhen } = {}) {
  const log = path.join(root, 'visited.log');
  rmSync(log, { force: true });
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, path.join(ROOT, 'scan-ats-full.mjs'),
      '--ats', 'lever', '--limit', '10', '--rotate', 'daily', '--json', ...args],
    { cwd: ROOT, env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_PORTALS: path.join(root, 'portals.yml'), CAREER_OPS_TRACKER: '', ...env } });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    const visited = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').sort() : []);
    const poll = stopWhen && setInterval(() => { if (visited().length >= stopWhen) { clearInterval(poll); setTimeout(() => child.kill('SIGTERM'), 300); } }, 50);
    child.on('error', reject);
    child.on('close', (code) => { clearInterval(poll); resolve({ code, stderr, visited: visited(), json: stdout ? JSON.parse(stdout) : null }); });
  });
}

test('the scanner moves on each run, and skips unusable directory rows', async () => {
  const root = sandbox(['bad slug!', 'also bad!', ...names(25)]);
  try {
    const first = await sweep(root);
    assert.equal(first.code, 0, first.stderr);
    assert.deepEqual(first.visited, names(25).slice(0, 10));
    assert.deepEqual(first.json.rotation, { lever: { next: 10, total: 25, held: false, retry: 0 } });
    assert.deepEqual((await sweep(root, { args: ['--dry-run'] })).visited, names(25).slice(10, 20));
    assert.deepEqual((await sweep(root)).visited, names(25).slice(10, 20), 'a preview does not move the place');
    assert.deepEqual((await sweep(root)).visited, [...names(5), ...names(25).slice(20)].sort());
    assert.match(readFileSync(path.join(root, 'data/pipeline.md'), 'utf8'), /co024/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('an offline run does not lose its place or a manual sweep checkpoint', async () => {
  const root = sandbox(names(25));
  const checkpoint = path.join(root, 'data/cache/ats-full-checkpoint.json');
  writeFileSync(checkpoint, JSON.stringify({ version: 1, current: null }));
  try {
    assert.equal((await sweep(root, { env: { STUB_OFFLINE: '1' } })).json.rotation.lever.held, true);
    assert.deepEqual((await sweep(root)).visited, names(25).slice(0, 10));
    assert.equal(existsSync(checkpoint), true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// Windows terminates a child without delivering SIGTERM.
test('a sweep stopped at its time limit saves its roles and its place', { skip: process.platform === 'win32' }, async () => {
  const root = sandbox(names(25));
  try {
    const stopped = await sweep(root, { env: { STUB_HANG: 'co006' }, stopWhen: 10 });
    assert.equal(stopped.code, 0, stopped.stderr);
    assert.equal(stopped.json.stoppedEarly, true);
    assert.equal(stopped.json.saved, true);
    assert.match(readFileSync(path.join(root, 'data/pipeline.md'), 'utf8'), /co005/);
    assert.equal((await sweep(root)).visited[0], 'co006');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('rotation refuses settings that would break it', async () => {
  const root = sandbox(names(3));
  try {
    for (const args of [['--shuffle'], ['--resume'], ['--rotate=../x']]) {
      const bad = args[0].startsWith('--rotate') ? spawnBad(root, ['--limit', '5', ...args]) : sweep(root, { args });
      assert.equal((await bad).code, 1, args.join(' '));
    }
    assert.equal((await spawnBad(root, ['--rotate', 'daily'])).code, 1, 'needs --limit');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function spawnBad(root, args) {
  return new Promise((resolve) => {
    spawn(process.execPath, [path.join(ROOT, 'scan-ats-full.mjs'), '--ats', 'lever', ...args], { cwd: ROOT, env: { ...process.env, CAREER_OPS_ROOT: root }, stdio: 'ignore' })
      .on('close', (code) => resolve({ code }));
  });
}
