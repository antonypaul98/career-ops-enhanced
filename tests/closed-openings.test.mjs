// A saved job that its employer has taken down must be noticed by the next scheduled
// scan, and nothing else may be marked: the real scanner runs here with fetch stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';
import { createClosedCheck, loadClosedOpenings, openingRef, pendingOpenings } from '../lib/closed-openings.mjs';

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const lever = (board, n) => `https://jobs.lever.co/${board}/${uuid(n)}`;
const row = (url, company = 'Acme', done = ' ') => `- [${done}] ${url} | ${company} | Platform Engineer | Austin, TX`;
const NOW = '2027-01-02T00:00:00.000Z';
const goneAfter = (rows, reads, previous) => {
  const check = createClosedCheck(pendingOpenings(rows.join('\n')), previous);
  for (const args of reads) check.read(...args);
  return check.result(NOW);
};

test('a job link is tied to its board, and a link of another shape to nothing', () => {
  const ids = (url) => { const ref = openingRef(url); return ref && [ref.source, ref.board, ref.id]; };
  assert.deepEqual(ids(`${lever('Acme', 1)}/apply?x=1`), ['lever', 'acme', uuid(1)]);
  assert.deepEqual(ids(`https://jobs.ashbyhq.com/Acme%20Labs/${uuid(2)}`), ['ashby', 'acme%20labs', uuid(2)]);
  for (const host of ['boards', 'job-boards', 'job-boards.eu']) assert.deepEqual(ids(`https://${host}.greenhouse.io/acme/jobs/42`), ['greenhouse', 'acme', '42']);
  assert.deepEqual(ids('https://acme.example/careers?gh_jid=42'), ['greenhouse', null, '42']);
  for (const url of ['nonsense', 'https://jobs.lever.co/acme', 'https://job-boards.greenhouse.io/embed/job_app?token=42', 'https://jobs.lever.co.evil.example/acme/' + uuid(1), 'https://acme.wd1.myworkdayjobs.com/x/job/Austin/Engineer_R1/apply', 'https://acme.wd1.myworkdayjobs.com/x']) assert.equal(ids(url), null, url);
});

test('only a saved job missing from a complete, readable board is marked', () => {
  const rows = [row(lever('acme', 1)), row(lever('acme', 2)), row(lever('other', 3)), row(lever('acme', 4), 'Acme', 'x')];
  const board = (...numbers) => numbers.map((n) => ({ url: lever('acme', n) }));
  const gone = (...jobs) => Object.keys(goneAfter(rows, [['lever', 'Acme', 'Acme', jobs]]).state.gone);
  assert.deepEqual(gone(...board(1, 9)), [lever('acme', 2)]);
  assert.deepEqual(gone(), [], 'an empty board proves nothing');
  assert.deepEqual(gone(...board(1), { url: 'https://jobs.lever.co/acme/new-shape' }), [], 'an unreadable link may be the saved job');
});

test('a Greenhouse job on the employer\'s own site is checked only against that employer', () => {
  const own = (n) => `https://acme.example/jobs?gh_jid=${n}`;
  const rows = [row(own(1)), row(own(2)), row(own(3), 'Acme Labs'), row('https://job-boards.greenhouse.io/acme/jobs/4')];
  const { state } = goneAfter(rows, [['greenhouse', 'acme', 'Acme', [{ url: own(1) }, { url: own(4) }]]]);
  assert.deepEqual(Object.keys(state.gone), [own(2)], 'a job that only moved to another link is still listed');
});

test('the first day is kept, a job listed again is cleared, and finished rows are dropped', () => {
  const first = '2026-12-30T00:00:00.000Z';
  const previous = { boards: {}, gone: { [lever('acme', 1)]: first, [lever('acme', 2)]: first, [lever('acme', 8)]: first } };
  const result = goneAfter([row(lever('acme', 1)), row(lever('acme', 2))], [['lever', 'acme', 'Acme', [{ url: lever('acme', 2) }]]], previous);
  assert.deepEqual(result.state.gone, { [lever('acme', 1)]: first });
  assert.deepEqual([result.checked, result.newlyGone], [2, 0]);
});

test('boards not read in the run are taken in turn, the longest unchecked first', () => {
  const pending = pendingOpenings(['a', 'b', 'c'].map((board) => row(lever(board, 1))).join('\n'));
  const check = createClosedCheck(pending, { boards: { 'lever:a': '2027-01-01T00:00:00.000Z' }, gone: {} });
  const names = (limit, sources = ['lever']) => check.unread(sources, limit).map((b) => b.board);
  assert.deepEqual(names(3), ['b', 'c', 'a']);
  assert.deepEqual(names(1), ['b']);
  assert.deepEqual(names(3, ['ashby']), [], 'a source the user switched off is not contacted');
  check.failed('lever', 'b');
  assert.deepEqual(names(3), ['c', 'a']);
  assert.deepEqual(Object.keys(check.result(NOW).state.boards).sort(), ['lever:a', 'lever:b'], 'a silent board waits its turn too');
});

test('a scheduled scan asks for each saved Workday job by its own record', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'closed-workday-'));
  const wd = (tenant, id) => `https://${tenant}.wd1.myworkdayjobs.com/Careers/job/Austin-TX/Engineer_${id}`;
  const urls = { open: wd('acme', 'R1'), gone: wd('acme', 'R2'), withdrawn: wd('acme', 'R3'), blocked: wd('acme', 'R4'), moved: wd('moved', 'R5'), empty: wd('empty', 'R6') };
  try {
    mkdirSync(path.join(root, 'data/cache/ats-companies'), { recursive: true });
    writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\n');
    for (const ats of ['workday', 'lever']) writeFileSync(path.join(root, `data/cache/ats-companies/${ats}.json`), '[]');
    writeFileSync(path.join(root, 'data/pipeline.md'), `## Pendientes\n${Object.values(urls).map((url) => row(url)).join('\n')}\n`);
    writeFileSync(path.join(root, 'stub.mjs'), `
import { appendFileSync } from 'node:fs';
globalThis.fetch = async (raw) => {
  const url = new URL(raw);
  appendFileSync(${JSON.stringify(path.join(root, 'calls.txt'))}, url.href + '\\n');
  const tenant = url.hostname.split('.')[0];
  if (url.pathname.endsWith('/jobs')) {
    if (tenant === 'moved') return Response.json({}, { status: 404 });
    return Response.json(tenant === 'empty' ? { total: 0, jobPostings: [] } : { total: 1, jobPostings: [{ title: 'Barista', externalPath: '/job/Austin-TX/Barista_R9', locationsText: 'Austin, TX', postedOn: 'Posted Today' }] });
  }
  const id = url.pathname.split('_').pop();
  if (id === 'R1') return Response.json({ jobPostingInfo: { title: 'Engineer', canApply: true } });
  if (id === 'R3') return Response.json({ errorCode: 'S22', httpStatus: 403 }, { status: 403 });
  if (id === 'R4') return new Response('<html>Access denied</html>', { status: 403 });
  return Response.json({ errorCode: 'S21', httpStatus: 404 }, { status: 404 });
};`);
    const sweep = (ats) => {
      const out = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, path.join(ROOT, 'scan-ats-full.mjs'),
        '--ats', ats, '--limit', '5', '--json', '--rotate', 'daily'], {
        cwd: ROOT, encoding: 'utf8', timeout: 60_000,
        env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_PORTALS: path.join(root, 'portals.yml'), CAREER_OPS_TRACKER: '' },
      });
      assert.equal(out.status, 0, out.stderr);
      return JSON.parse(out.stdout).savedJobs;
    };
    const calls = () => (existsSync(path.join(root, 'calls.txt')) ? readFileSync(path.join(root, 'calls.txt'), 'utf8') : '');
    assert.deepEqual(sweep('lever'), { checked: 0, gone: 0 });
    assert.doesNotMatch(calls(), /myworkdayjobs/, 'a source the user switched off is not contacted');

    assert.deepEqual(sweep('workday'), { checked: 3, gone: 2 });
    assert.deepEqual(Object.keys(loadClosedOpenings(path.join(root, 'data/closed-openings.json')).gone).sort(), [urls.gone, urls.withdrawn],
      'a blocked request, a moved site and an empty site prove nothing');
    assert.equal(calls().match(/acme\.\S+\/jobs$/gm).length, 1, 'a careers site is looked at once, not once per job');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a scheduled scan asks for each saved SmartRecruiters job by its own record', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'closed-smartrecruiters-'));
  const sr = (id) => `https://jobs.smartrecruiters.com/SyntheticCo/${id}-engineer`;
  try {
    mkdirSync(path.join(root, 'data/cache/ats-companies'), { recursive: true });
    writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\n');
    writeFileSync(path.join(root, 'data/cache/ats-companies/lever.json'), '[]');
    writeFileSync(path.join(root, 'data/pipeline.md'), `## Pendientes\n${[1, 2, 3, 4, 5].map((id) => row(sr(id))).join('\n')}\n`);
    writeFileSync(path.join(root, 'stub.mjs'), `
import { appendFileSync } from 'node:fs';
globalThis.fetch = async (raw) => {
  const url = new URL(raw);
  appendFileSync(${JSON.stringify(path.join(root, 'calls.txt'))}, url.href + '\\n');
  const id = url.pathname.match(/SyntheticCo\\/postings\\/(\\d+)$/)?.[1];
  if (!id) return Response.json({ totalFound: 0, content: [] });
  if (id === '3') return Response.json({}, { status: 404 });
  if (id === '4') return Response.json({ id, name: 'Engineer' });
  if (id === '5') return Response.json({ id: '99', active: false });
  return Response.json({ id, active: id === '1' });
};`);
    const sweep = (ats) => {
      const out = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, path.join(ROOT, 'scan-ats-full.mjs'),
        '--ats', ats, '--limit', '5', '--json', '--rotate', 'daily'], {
        cwd: ROOT, encoding: 'utf8', timeout: 60_000,
        env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_PORTALS: path.join(root, 'portals.yml'), CAREER_OPS_TRACKER: '' },
      });
      assert.equal(out.status, 0, out.stderr);
      return JSON.parse(out.stdout).savedJobs;
    };
    assert.deepEqual(sweep('lever'), { checked: 0, gone: 0 });
    assert.equal(existsSync(path.join(root, 'calls.txt')), false, 'a source the user switched off is not contacted');
    assert.deepEqual(sweep('smartrecruiters'), { checked: 2, gone: 1 });
    assert.deepEqual(Object.keys(loadClosedOpenings(path.join(root, 'data/closed-openings.json')).gone), [sr(2)],
      'a missing record, one without the flag and the record of another job prove nothing');
    assert.equal(readFileSync(path.join(root, 'calls.txt'), 'utf8').match(/SyntheticCo\/postings\/\d+$/gm).length, 5, 'each saved job is asked for once');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a scheduled scan marks saved jobs that were taken down, and says so', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'closed-openings-'));
  const pipeline = path.join(root, 'data/pipeline.md');
  const file = path.join(root, 'data/closed-openings.json');
  // "far" is not in the directory, so only the extra check of saved jobs reaches it.
  const saved = [row(lever('near', 1)), row(lever('near', 2)), row(lever('far', 3)), row(lever('down', 4))];
  const text = `# Pipeline\n\n## Pendientes\n${saved.join('\n')}\n`;
  const sweep = (...extra) => {
    const out = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, path.join(ROOT, 'scan-ats-full.mjs'),
      '--ats', 'lever', '--limit', '5', '--json', '--rotate', 'daily', ...extra], {
      cwd: ROOT, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_PORTALS: path.join(root, 'portals.yml'), CAREER_OPS_TRACKER: '' },
    });
    assert.equal(out.status, 0, out.stderr);
    return JSON.parse(out.stdout);
  };
  try {
    mkdirSync(path.join(root, 'data/cache/ats-companies'), { recursive: true });
    writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\n');
    writeFileSync(path.join(root, 'data/cache/ats-companies/lever.json'), '["near"]');
    writeFileSync(pipeline, text);
    writeFileSync(path.join(root, 'stub.mjs'), `
globalThis.fetch = async (raw) => {
  const board = new URL(raw).pathname.split('/').pop();
  if (board === 'down') throw new TypeError('fetch failed');
  const n = { near: 1, far: 9 }[board];
  return Response.json([{ text: 'Barista', hostedUrl: 'https://jobs.lever.co/' + board + '/00000000-0000-4000-8000-' + String(n).padStart(12, '0'), createdAt: Date.now(), categories: { location: 'Austin, TX' } }]);
};`);
    sweep('--dry-run');
    assert.equal(existsSync(file), false, 'a preview records nothing');

    assert.deepEqual(sweep().savedJobs, { checked: 3, gone: 2 });
    assert.deepEqual(Object.keys(loadClosedOpenings(file).gone).sort(), [lever('far', 3), lever('near', 2)]);
    assert.equal(readFileSync(pipeline, 'utf8'), text, 'the inbox file itself is not changed');
    assert.equal(sweep().savedJobs.gone, 0, 'a job is reported once');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
