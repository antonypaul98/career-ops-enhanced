// A saved scan that includes iCIMS, run through the real scheduler command and
// the real sweep against a synthetic directory with fetch stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';
import { SOURCES } from '../scan-ats-full.mjs';

const skip = !existsSync(path.join(ROOT, 'web/src'));

test('every source the dashboard offers is one the sweep can run', { skip }, () => {
  const offered = [...readFileSync(path.join(ROOT, 'web/src/lib/explore.ts'), 'utf8').match(/ATS_SOURCES: AtsSource\[\] = \[([^\]]*)\]/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.ok(offered.includes('icims'));
  for (const id of offered) assert.ok(SOURCES[id], id);
});

test('a scheduled iCIMS scan dates, names and locates roles, and keeps only fresh US ones', { skip }, async () => {
  const { buildScanCommand } = await import('../web/scripts/scheduled-jobs-runner.mjs');
  const root = mkdtempSync(path.join(tmpdir(), 'icims-sweep-'));
  try {
    mkdirSync(path.join(root, 'data/cache/ats-companies'), { recursive: true });
    writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\nqualification_filter:\n  us_only: true\n');
    writeFileSync(path.join(root, 'data/cache/ats-companies/icims.json'), JSON.stringify(['careers-acmefreight']));
    writeFileSync(path.join(root, 'stub.mjs'), `
const day = (n) => new Date(Date.now() - n * 864e5).toISOString();
const jobs = {
  1: { place: 'US-NM-Albuquerque', posted: day(1) },
  2: { place: 'IN-KA-Bengaluru', posted: day(1) },
  3: { place: '', posted: day(1), address: { addressLocality: 'Pune', addressRegion: 'MH', addressCountry: 'IN' } },
  4: { place: '', posted: day(1), address: { addressLocality: 'Santa Fe', addressRegion: 'New Mexico', addressCountry: 'US' } },
  5: { place: 'US-TX-Austin', posted: day(90) },
};
globalThis.fetch = async (raw) => {
  const url = new URL(raw);
  if (url.hostname !== 'careers-acmefreight.icims.com') throw new Error('unexpected host ' + url.hostname);
  const id = url.pathname.match(/^\\/jobs\\/(\\d+)\\//)?.[1];
  const html = id
    ? '<script type="application/ld+json">' + JSON.stringify({ '@type': 'JobPosting', datePosted: jobs[id].posted, hiringOrganization: { name: 'Acme Freight' }, jobLocation: { address: jobs[id].address } }) + '</script>'
    : url.searchParams.get('pr') !== '0' ? '' : Object.entries(jobs).map(([n, job]) => '<li class="iCIMS_JobCardItem"><a class="iCIMS_Anchor" href="/jobs/' + n + '/platform-engineer/job"><h3>Platform Engineer ' + n + '</h3></a>'
      + (job.place ? '<span class="field-label">Location</span><span>' + job.place + '</span>' : '') + '</li>').join('');
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
};`);
    const { script, args } = buildScanCommand({ id: 'daily', engine: 'full', filters: { ats: ['icims'], sinceDays: 7, limitPerAts: 50 } });
    const run = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, path.join(ROOT, script), ...args], {
      cwd: ROOT, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_PORTALS: path.join(root, 'portals.yml'), CAREER_OPS_TRACKER: '' },
    });
    assert.equal(run.status, 0, run.stderr);
    const result = JSON.parse(run.stdout);
    assert.deepEqual(result.offers.map((o) => [o.title, o.company, o.location]).sort(), [
      ['Platform Engineer 1', 'Acme Freight', 'US-NM-Albuquerque'],
      ['Platform Engineer 4', 'Acme Freight', 'Santa Fe, New Mexico, United States'],
    ]);
    assert.equal(result.rotation.icims.total, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
