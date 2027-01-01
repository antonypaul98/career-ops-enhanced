// A saved scan that includes BambooHR, run through the real scheduler command
// and the real sweep against a synthetic directory with fetch stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';
import { parseBambooHRResponse } from '../providers/bamboohr.mjs';

const skip = !existsSync(path.join(ROOT, 'web/src'));

test('a BambooHR place is read from whichever location record the board fills', () => {
  const place = (row) => parseBambooHRResponse({ result: [{ id: 1, jobOpeningName: 'SRE', ...row }] }, 'acme', 'https://acme.bamboohr.com')[0].location;
  const none = { city: null, state: null };
  assert.equal(place({ location: none, atsLocation: { city: 'Austin', state: 'Texas', country: 'United States' } }), 'Austin, Texas, United States');
  assert.equal(place({ location: { city: 'provo ', state: 'Utah' }, atsLocation: { city: null, country: null } }), 'provo, Utah');
  assert.equal(place({ location: none, atsLocation: { city: 'Toronto', state: null, province: 'Ontario', country: 'Canada' }, isRemote: true }), 'Toronto, Ontario, Canada, Remote');
  // Country codes must not read as Indiana or Delaware.
  assert.equal(place({ location: none, atsLocation: { city: 'Pune', state: 'MH', country: 'IN' } }), 'Pune, MH, India');
  // Two different places are never blended into one address.
  assert.equal(place({ location: { city: 'Denver', state: null }, atsLocation: { city: 'Austin', state: 'Texas' } }), 'Denver');
  assert.equal(place({ location: null, isRemote: 1 }), 'Remote');
});

test('a scheduled BambooHR scan keeps only open, fresh US roles', { skip }, async () => {
  const { buildScanCommand } = await import('../web/scripts/scheduled-jobs-runner.mjs');
  const root = mkdtempSync(path.join(tmpdir(), 'bamboohr-sweep-'));
  try {
    mkdirSync(path.join(root, 'data/cache/ats-companies'), { recursive: true });
    writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\nqualification_filter:\n  us_only: true\n  employment_types: [full_time]\n');
    writeFileSync(path.join(root, 'data/cache/ats-companies/bamboohr.json'), JSON.stringify(['acmefreight']));
    writeFileSync(path.join(root, 'stub.mjs'), `
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const us = { atsLocation: { city: 'Austin', state: 'Texas', country: 'United States' } };
const jobs = {
  1: { ...us, datePosted: day(1), employmentStatusLabel: 'Full-Time' },
  2: { ...us, datePosted: day(1), employmentStatusLabel: 'Full-Time', jobOpeningStatus: 'Closed' },
  3: { ...us, datePosted: day(90), employmentStatusLabel: 'Full-Time' },
  4: { atsLocation: { city: 'Pune', state: 'MH', country: 'IN' }, datePosted: day(1), employmentStatusLabel: 'Full-Time' },
  5: { ...us, datePosted: day(1), employmentStatusLabel: 'Part-Time' },
};
globalThis.fetch = async (raw) => {
  const url = new URL(raw);
  if (url.hostname !== 'acmefreight.bamboohr.com') throw new Error('unexpected host ' + url.hostname);
  const id = url.pathname.match(/^\\/careers\\/(\\d+)\\/detail$/)?.[1];
  const row = (n) => ({ id: n, jobOpeningName: 'Platform Engineer ' + n, location: { city: null, state: null }, atsLocation: jobs[n].atsLocation, isRemote: null });
  return Response.json({ result: id ? { jobOpening: { jobOpeningStatus: 'Open', ...row(id), ...jobs[id], description: '<p>Run our platform.</p>' } } : Object.keys(jobs).map(row) });
};`);
    const { script, args } = buildScanCommand({ id: 'daily', engine: 'full', filters: { ats: ['bamboohr'], sinceDays: 7, limitPerAts: 50 } });
    const run = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, path.join(ROOT, script), ...args], {
      cwd: ROOT, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_PORTALS: path.join(root, 'portals.yml'), CAREER_OPS_TRACKER: '' },
    });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout).offers.map((o) => [o.title, o.location, o.url]), [
      ['Platform Engineer 1', 'Austin, Texas, United States', 'https://acmefreight.bamboohr.com/careers/1'],
    ]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
