// A saved "portals" scan, run through the real scheduler and the real scan.mjs
// against synthetic boards with fetch stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';

const skip = !existsSync(path.join(ROOT, 'web/src'));

test('a scheduled portals scan applies the US-only and eligibility choices', { skip }, async () => {
  const { executeJob } = await import('../web/scripts/scheduled-jobs-runner.mjs');
  const scan = (filters) => {
    const root = mkdtempSync(path.join(tmpdir(), 'portals-sweep-'));
    try {
      mkdirSync(path.join(root, 'data'), { recursive: true });
      writeFileSync(path.join(root, 'data/pipeline.md'), '# Pipeline\n\n## Pending\n');
      writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive: [engineer]\ntracked_companies:\n  - name: Acme Freight\n    careers_url: https://job-boards.greenhouse.io/acmefreight\n');
      writeFileSync(path.join(root, 'stub.mjs'), `
const jobs = [['San Francisco', 'No security clearance required.'], ['Austin, TX', 'Run our platform.'], ['Bengaluru, IN', 'x'], ['London', 'x'], ['Remote', 'x']];
globalThis.fetch = async (raw) => {
  const url = new URL(raw);
  if (url.hostname !== 'boards-api.greenhouse.io') throw new Error('unexpected host ' + url.hostname);
  const now = new Date().toISOString();
  return Response.json({ jobs: jobs.map(([name, content], i) => ({ id: i + 1, title: 'Platform Engineer ' + (i + 1), content, location: { name },
    absolute_url: 'https://job-boards.greenhouse.io/acmefreight/jobs/' + (i + 1), first_published: now, updated_at: now })) });
};`);
      const result = executeJob(root, { id: '11111111-1111-4111-8111-111111111111', engine: 'portals', filters }, {
        spawnFn: (bin, args, options) => spawnSync(bin, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, ...args],
          { ...options, timeout: 60_000, env: { ...options.env, CAREER_OPS_TRACKER: '', CAREER_OPS_PIPELINE: '', CAREER_OPS_SCAN_HISTORY: '' } }),
      });
      assert.equal(result.state, 'success', result.message);
      const saved = [...readFileSync(path.join(root, 'data/pipeline.md'), 'utf8').matchAll(/acmefreight\/jobs\/(\d+)/g)].map((m) => Number(m[1]));
      return { saved, rolesFound: result.rolesFound, message: result.message };
    } finally { rmSync(root, { recursive: true, force: true }); }
  };
  assert.deepEqual(scan({}), { saved: [1, 2], rolesFound: 2,
    message: 'Scan finished with 2 matching roles. 3 left out by the US-only and eligibility choices.' });
  assert.deepEqual(scan({ noClearance: true }).saved, [1]);
  assert.deepEqual(scan({ usOnly: false }).saved, [1, 2, 3, 4, 5]);
});
