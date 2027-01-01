// A scheduled `portals` scan must not report an outage as a quiet day. The real
// scanner runs here, so its printed summary and the runner that reads it cannot
// drift apart. Synthetic boards only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// A checkout without the dashboard has no runner to test (#3269).
const skip = existsSync(join(ROOT, 'web', 'src')) ? false : 'web/ is not in this checkout';
const { executeJob } = skip ? {} : await import('../web/scripts/scheduled-jobs-runner.mjs');

const company = (name) => `  - name: "${name}"\n    careers_url: https://jobs.lever.co/${name.toLowerCase().replace(/\W+/g, '')}\n`;

/** @param {string[]} names @param {string} respond body of the stubbed fetch(url) */
function runPortalsJob(names, respond) {
  const root = mkdtempSync(join(tmpdir(), 'career-ops-portals-outage-'));
  try {
    mkdirSync(join(root, 'config'));
    writeFileSync(join(root, 'config', 'profile.yml'), '{}\n');
    writeFileSync(join(root, 'portals.yml'),
      `title_filter:\n  positive: [engineer]\ntracked_companies:${names.length ? `\n${names.map(company).join('')}` : ' []\n'}`);
    const stub = join(root, 'stub-fetch.mjs');
    writeFileSync(stub, `globalThis.fetch = async (input) => { const url = String(input?.url || input); ${respond} };\n`);
    let calls = 0;
    const result = executeJob(root, { id: '11111111-1111-4111-8111-111111111111', engine: 'portals', filters: {} }, {
      spawnFn: (bin, args, options) => {
        calls += 1;
        return spawnSync(bin, ['--import', pathToFileURL(stub).href, ...args], { ...options, timeout: 60_000 });
      },
    });
    return { ...result, calls };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

const DOWN = "return new Response('gone', { status: 404 });";

test('a portals scan that could read no employer is a failure, and is not repeated', { skip }, () => {
  const result = runPortalsJob(['Acme One', 'Acme Two'], DOWN);
  assert.equal(result.state, 'failed', result.message);
  assert.match(result.message, /^None of the 2 employers in portals\.yml could be read\./);
  assert.equal(result.calls, 1);
});

test('a partly answered portals scan succeeds and names who did not answer', { skip }, () => {
  const result = runPortalsJob(['Acme One', 'Acme; Two (US)'], `if (url.includes('acmeone')) return Response.json([]); ${DOWN}`);
  assert.equal(result.state, 'success', result.message);
  assert.match(result.message, / 1 of 2 employers did not answer: Acme Two \(US\)\.$/);
});

test('a portals scan whose employers all answered says nothing about outages', { skip }, () => {
  const result = runPortalsJob(['Acme One'], 'return Response.json([]);');
  assert.equal(result.state, 'success', result.message);
  assert.equal(result.message, 'Scan finished with 0 matching roles.');
});

test('a portals scan with nothing to read is a failure', { skip }, () => {
  const result = runPortalsJob([], DOWN);
  assert.equal(result.state, 'failed', result.message);
  assert.match(result.message, /^No employer in portals\.yml could be scanned\./);
});
