// The reviewed US employers must be checked on every capped sweep without
// disturbing the rotating place. The sweep tests run the real CLI against a
// synthetic directory with fetch stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REVIEWED_EMPLOYERS_PATH, boardId, loadReviewedEmployers, reviewedEntries } from '../lib/reviewed-employers.mjs';
import { SOURCES } from '../scan-ats-full.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const companies = Array.from({ length: 12 }, (_, i) => `co${String(i).padStart(2, '0')}`);
const reviewed = loadReviewedEmployers().lever;

test('every listed board is usable, unique, and backed by a link on that same board', () => {
  const { employers } = JSON.parse(readFileSync(REVIEWED_EMPLOYERS_PATH, 'utf8'));
  const seen = new Set();
  for (const row of employers) {
    const entry = SOURCES[row.ats]?.toEntry(row.board);
    assert.ok(entry, `${row.name}: unusable board`);
    const id = `${row.ats}:${boardId(row.board)}`;
    assert.equal(seen.has(id), false, `${id} listed twice`);
    seen.add(id);
    const evidence = new URL(row.evidence);
    const board = new URL(entry.careers_url);
    const host = (h) => (row.ats === 'greenhouse' ? h.replace(/^(job-)?boards\./, '') : h);
    assert.equal(host(evidence.hostname), host(board.hostname), row.name);
    // An iCIMS board is its own host, compared above; the others share one host.
    if (row.ats !== 'icims') assert.ok(evidence.pathname.toLowerCase().split('/').includes(board.pathname.slice(1).toLowerCase()), `${row.name}: evidence is another board`);
    // A bare board page does not show whose board it is; a posting does.
    assert.match(evidence.pathname, row.ats === 'greenhouse' ? /\/jobs\/\d+$/ : row.ats === 'workday' ? /\/job\/.+_[\w-]+$/ : row.ats === 'icims' ? /^\/jobs\/\d+\/[^/]+\/job$/ : row.ats === 'rippling' ? /^\/[^/]+\/jobs\/[0-9a-f-]{36}$/ : /^\/[^/]+\/[^/]+$/, `${row.name}: evidence is not one job`);
  }
});

test('well-known employers of cloud, platform and data engineers are read on every US-only scan', () => {
  const bySource = loadReviewedEmployers();
  const expected = {
    greenhouse: ['Airbnb', 'Chainguard', 'Coinbase', 'Cribl', 'MongoDB', 'PagerDuty', 'Pinterest', 'Roblox', 'Rubrik', 'SoFi', 'Vercel'],
    ashby: ['Cursor', 'LangChain', 'Modal', 'Notion', 'Perplexity', 'Plaid', 'Render'],
    lever: ['AHEAD', 'Coalfire', 'FloQast', 'JumpCloud', 'Shield AI', 'Spotify', 'Sysdig', 'Veeva Systems', 'WHOOP'],
    icims: ['Atlassian', 'Cotiviti', 'HealthEdge', 'Origami Risk', 'Stifel', 'W. R. Berkley'],
    workday: ['Adobe', 'Broadcom', 'Dell Technologies', 'Fidelity Investments', 'Fiserv', 'GEICO', 'General Motors', 'Hewlett Packard Enterprise', 'Morgan Stanley', 'Red Hat', 'Target', 'Vanguard', 'Zillow'],
  };
  for (const [source, names] of Object.entries(expected)) {
    const read = reviewedEntries(bySource[source], SOURCES[source].toEntry).map((entry) => entry.name);
    assert.deepEqual(names.filter((name) => !read.includes(name)), [], source);
  }
});

test('a row shows the employer name and keeps its account name for title overrides', () => {
  const [entry] = reviewedEntries([{ name: 'Bank of America', board: 'ghr|wd1|lateral-us' }, { name: 'Bad', board: 'no good' }], SOURCES.workday.toEntry);
  assert.equal(entry.name, 'Bank of America');
  assert.equal(entry.slug, 'ghr');
});

test('a missing or damaged list leaves the sweep without employers, not broken', () => {
  assert.deepEqual(loadReviewedEmployers(path.join(tmpdir(), 'no-such-list.json')), {});
});

function sandbox(directory) {
  const root = mkdtempSync(path.join(tmpdir(), 'employers-sweep-'));
  mkdirSync(path.join(root, 'data/cache/ats-companies'), { recursive: true });
  writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\n');
  writeFileSync(path.join(root, 'data/cache/ats-companies/lever.json'), JSON.stringify(directory));
  writeFileSync(path.join(root, 'stub.mjs'), `import { appendFileSync } from 'node:fs';
globalThis.fetch = async (url) => {
  const slug = new URL(url).pathname.split('/').filter(Boolean).pop();
  appendFileSync(${JSON.stringify(path.join(root, 'visited.log'))}, slug + '\\n');
  if (slug === process.env.STUB_DOWN) throw new TypeError('fetch failed');
  return new Response(JSON.stringify([{ id: slug, text: 'Platform Engineer', hostedUrl: 'https://jobs.lever.co/' + slug + '/1', createdAt: Date.now(), categories: { location: 'Austin, TX' } }]), { status: 200 });
};`);
  return root;
}

function sweep(root, args, env = {}) {
  const log = path.join(root, 'visited.log');
  rmSync(log, { force: true });
  const run = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, path.join(ROOT, 'scan-ats-full.mjs'),
    '--ats', 'lever', '--json', ...args],
  { cwd: ROOT, encoding: 'utf8', env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_PORTALS: path.join(root, 'portals.yml'), CAREER_OPS_TRACKER: '', ...env } });
  return { code: run.status, stderr: run.stderr, visited: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [], json: run.stdout ? JSON.parse(run.stdout) : null };
}

const boards = reviewed.map((row) => row.board);
const ROTATE = ['--limit', '5', '--rotate', 'daily', '--us-employers'];

test('every scheduled run checks the employers and still walks the directory', () => {
  // The employers are in the public directory too; they must be read only once.
  const root = sandbox([...companies, ...boards.map((b) => b.toUpperCase())]);
  try {
    for (const expected of [companies.slice(0, 5), companies.slice(5, 10), [...companies.slice(10), ...companies.slice(0, 3)]]) {
      const run = sweep(root, ROTATE);
      assert.equal(run.code, 0, run.stderr);
      assert.deepEqual([...run.visited].sort(), [...boards, ...expected].sort());
      assert.deepEqual(run.json.usEmployers, { checked: boards.length, noAnswer: [] });
      assert.equal(run.json.rotation.lever.total, companies.length);
    }
    assert.ok(readFileSync(path.join(root, 'data/pipeline.md'), 'utf8').includes(reviewed[0].name));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('an employer that does not answer is named and does not move the place', () => {
  const root = sandbox(companies);
  try {
    const run = sweep(root, ROTATE, { STUB_DOWN: boards[0] });
    assert.deepEqual(run.json.usEmployers.noAnswer, [reviewed[0].name]);
    assert.deepEqual(run.json.rotation.lever, { next: 5, total: 12, held: false, retry: 0 });
    assert.deepEqual(sweep(root, ROTATE, { STUB_DOWN: 'co06' }).json.rotation.lever, { next: 10, total: 12, held: false, retry: 1 });
    assert.ok(sweep(root, ROTATE).visited.includes('co06'), 'the silent company is retried');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a random Explore sample includes the employers; without the flag nothing changes', () => {
  const root = sandbox(companies);
  try {
    const sample = sweep(root, ['--limit', '3', '--shuffle', '--dry-run', '--us-employers']);
    assert.equal(sample.visited.length, 3 + boards.length);
    for (const board of boards) assert.ok(sample.visited.includes(board));
    const plain = sweep(root, ['--limit', '3', '--dry-run']);
    assert.deepEqual([...plain.visited].sort(), companies.slice(0, 3));
    assert.equal('usEmployers' in plain.json, false);
    assert.equal(sweep(root, ['--limit', '3', '--us-employers']).code, 1, 'needs --rotate or --shuffle');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a reposting account in the directory is never read as an employer', () => {
  const root = sandbox(['jobgether', 'Jobgether', ...companies]);
  try {
    const run = sweep(root, ['--limit', '5', '--rotate', 'daily']);
    assert.deepEqual([...run.visited].sort(), companies.slice(0, 5));
    assert.equal(run.json.rotation.lever.total, companies.length);
    assert.equal(sweep(root, ['--dry-run']).visited.some((slug) => /jobgether/i.test(slug)), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
