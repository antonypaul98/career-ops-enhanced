// The public iCIMS directory lists about a third of its boards twice. A capped
// scan must read each board once, and a reviewed employer keeps its known name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';
import { SOURCES, uniqueBoards } from '../scan-ats-full.mjs';

const { toEntry } = SOURCES.icims;

test('two names for one board count once, in order, keeping the one with a fallback', () => {
  assert.deepEqual(uniqueBoards(['acme', 'beta', 'careers-acme'], toEntry), ['acme', 'beta']);
  assert.deepEqual(uniqueBoards(['careers-acme', 'careers-beta', 'acme', 'zeta'], toEntry), ['careers-beta', 'acme', 'zeta']);
});

test('different boards of one employer are all kept, and so is a name no source can use', () => {
  const list = ['acme', 'uscareers-acme', 'globalcareers-acme', 'jobs-acme', 'not usable', 'also not'];
  assert.deepEqual(uniqueBoards(list, toEntry), list);
});

test('a board already read this run is left out under either name', () => {
  assert.deepEqual(uniqueBoards(['acme', 'careers-acme', 'beta'], toEntry, [toEntry('careers-acme').careers_url]), ['beta']);
});

test('a scan reads each board once and shows the name people know', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'icims-once-'));
  const log = path.join(root, 'visited.log');
  try {
    mkdirSync(path.join(root, 'data/cache/ats-companies'), { recursive: true });
    writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\n');
    writeFileSync(path.join(root, 'data/cache/ats-companies/icims.json'),
      JSON.stringify(['aaa', 'bbb', 'careers-aaa', 'careers-bbb', 'careers-ccc', 'careers-stifel', 'ccc', 'stifel']));
    writeFileSync(path.join(root, 'stub.mjs'), `import { appendFileSync } from 'node:fs';
globalThis.fetch = async (raw) => {
  const url = new URL(raw);
  if (url.pathname === '/jobs/search' && url.searchParams.get('pr') === '0') appendFileSync(${JSON.stringify(log)}, url.hostname + '\\n');
  const html = url.pathname !== '/jobs/search'
    ? '<script type="application/ld+json">' + JSON.stringify({ '@type': 'JobPosting', datePosted: new Date().toISOString(), hiringOrganization: { name: 'Legal Entity ' + url.hostname } }) + '</script>'
    : url.searchParams.get('pr') !== '0' ? ''
    : '<li class="iCIMS_JobCardItem"><a href="/jobs/1/engineer/job"><h3>Platform Engineer</h3></a><span class="field-label">Location</span><span>US-TX-Austin</span></li>';
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
};`);
    const run = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, path.join(ROOT, 'scan-ats-full.mjs'),
      '--ats', 'icims', '--json', '--limit', '3', '--rotate', 'daily', '--us-employers'], {
      cwd: ROOT, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, CAREER_OPS_ROOT: root, CAREER_OPS_PORTALS: path.join(root, 'portals.yml'), CAREER_OPS_TRACKER: '' },
    });
    assert.equal(run.status, 0, run.stderr);
    const visited = readFileSync(log, 'utf8').trim().split('\n');
    assert.equal(new Set(visited).size, visited.length, 'a board was read twice');
    for (const board of ['aaa', 'bbb', 'ccc', 'stifel']) assert.ok(visited.includes(`careers-${board}.icims.com`), board);
    const result = JSON.parse(run.stdout);
    assert.equal(result.rotation.icims.total, 3);
    const names = result.offers.map((offer) => offer.company);
    assert.ok(names.includes('Stifel'), names.join());
    assert.ok(names.includes('Legal Entity careers-aaa.icims.com'), names.join());
  } finally { rmSync(root, { recursive: true, force: true }); }
});
