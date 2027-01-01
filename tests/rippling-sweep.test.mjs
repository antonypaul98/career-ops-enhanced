// Rippling has no public company directory and its list has no dates. Runs the real
// scheduler command and sweep with fetch stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';
import rippling, { ripplingPosting } from '../providers/rippling.mjs';
import { loadReviewedEmployers } from '../lib/reviewed-employers.mjs';

const skip = !existsSync(path.join(ROOT, 'web/src'));
const rows = loadReviewedEmployers().rippling;
const uuid = (n) => `00000000-0000-4000-8000-00000000000${n}`;

test('only a real posting link resolves to an API record', () => {
  const link = `https://ats.rippling.com/acme/jobs/${uuid(1)}`;
  const detailUrl = `https://ats.rippling.com/api/v2/board/acme/jobs/${uuid(1)}`;
  for (const ok of [link, `${link}/`, `${link}?s=x`, link.replace('/acme', '/en-GB/acme')]) assert.equal(ripplingPosting(ok)?.detailUrl, detailUrl);
  for (const bad of [undefined, 'x', link.replace('https', 'http'), link.replace('ats.', 'evil.'), link.replace('.com', '.com:8443'),
    link.replace('acme', '..%2fx'), 'https://ats.rippling.com/acme/jobs', `${link}/apply`]) assert.equal(ripplingPosting(bad), null);
});

test('a record for another posting, or one without a date, leaves the role undated', async () => {
  for (const detail of [null, {}, { uuid: uuid(2), createdOn: '2026-12-30' }, { uuid: uuid(1), createdOn: 'soon' }]) {
    const job = { title: 'SRE', url: `https://ats.rippling.com/acme/jobs/${uuid(1)}` };
    await rippling.enrichDate(job, { fetchJson: async () => detail });
    assert.equal('postedAt' in job, false);
  }
});

test('a scheduled scan dates Rippling roles and keeps only fresh, full-time US ones', { skip }, async () => {
  const { buildScanCommand } = await import('../web/scripts/scheduled-jobs-runner.mjs');
  const root = mkdtempSync(path.join(tmpdir(), 'rippling-sweep-'));
  try {
    mkdirSync(path.join(root, 'data'));
    writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\nqualification_filter:\n  us_only: true\n  employment_types: [full_time]\n');
    const [withJobs, down, empty] = rows;
    const stub = path.join(root, 'stub.mjs');
    writeFileSync(stub, `
const ago = (n) => new Date(Date.now() - n * 864e5).toISOString();
const full = { label: 'SALARIED_FT', id: 'Salaried, full-time' };
const row = (n, name, places, createdOn, employmentType = full) => ({ id: '00000000-0000-4000-8000-00000000000' + n, name, places, createdOn, employmentType });
const jobs = [
  row(1, 'Platform Engineer fresh', ['Remote (United States)', 'Remote (Canada)'], ago(1)),
  row(2, 'Platform Engineer old', ['Austin, TX'], ago(90)),
  row(3, 'Platform Engineer abroad', ['Bangalore, India'], ago(1)),
  row(4, 'Platform Engineer part-time', ['Austin, TX'], ago(1), { label: 'HOURLY_PT', id: 'Hourly, part-time' }),
  row(5, 'Barista', ['Austin, TX'], ago(1)),
];
globalThis.fetch = async (raw) => {
  const url = new URL(raw);
  const [, board, id] = url.hostname === 'ats.rippling.com' && url.pathname.match(/^\\/api\\/v2\\/board\\/([^/]+)\\/jobs(?:\\/(.+))?$/) || [];
  if (!board) throw new Error('unexpected request ' + raw);
  if (id) {
    const job = jobs.find((j) => j.id === id);
    if (!job || [3, 5].includes(jobs.indexOf(job) + 1)) throw new Error('a filtered-out role must not cost a request');
    return Response.json({ uuid: id, name: job.name, createdOn: job.createdOn, employmentType: job.employmentType, description: { role: '<p>Run the platform.</p>' } });
  }
  if (board === ${JSON.stringify(down.board)}) return new Response('', { status: 404 });
  const own = board === ${JSON.stringify(withJobs.board)} ? jobs : board === ${JSON.stringify(empty.board)} ? [] : [jobs[4]];
  return Response.json({ items: own.map((j) => ({ id: j.id, name: j.name, url: 'https://ats.rippling.com/' + board + '/jobs/' + j.id, locations: j.places.map((name) => ({ name })) })) });
};`);
    const { script, args } = buildScanCommand({ id: 'daily', engine: 'full', filters: { ats: ['rippling'], sinceDays: 7, limitPerAts: 3 } });
    const out = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, path.join(ROOT, script), ...args], {
      cwd: ROOT, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_PORTALS: path.join(root, 'portals.yml'), CAREER_OPS_TRACKER: '' },
    });
    assert.equal(out.status, 0, out.stderr);
    const result = JSON.parse(out.stdout);
    assert.deepEqual(result.offers.map((o) => [o.company, o.title, o.location, o.url]), [
      [withJobs.name, 'Platform Engineer fresh', 'Remote (United States) · Remote (Canada)', `https://ats.rippling.com/${withJobs.board}/jobs/${uuid(1)}`],
    ]);
    assert.deepEqual([result.usEmployers.checked, result.companiesScanned, result.capHit], [rows.length, rows.length, false]);
    assert.deepEqual([...result.usEmployers.noAnswer].sort(), [down.name, empty.name].sort());
  } finally { rmSync(root, { recursive: true, force: true }); }
});
