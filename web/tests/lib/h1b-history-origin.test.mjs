import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

// Execute the actual route with only its private data root replaced. No index,
// candidate data, model or network lookup is available in this fixture.
async function route(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h1b-origin-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let source = fs.readFileSync(new URL('../../src/app/api/h1b-history/route.ts', import.meta.url), 'utf8');
  source = source.replace('import { careerOpsRoot } from "@/lib/career-ops";',
    `const careerOpsRoot = () => ${JSON.stringify(root)};`);
  source = source.replace(/"@\/lib\/([^"\n]+)"/g, (_, name) =>
    JSON.stringify(new URL('../../src/lib/' + name, import.meta.url).href));
  return import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(source)).toString('base64'));
}

test('H-1B history accepts the browser Host even when Next reconstructs an internal request URL', async t => {
  const { POST } = await route(t);
  for (const host of ['127.0.0.1:3005', 'localhost:3005', '[::1]:3005']) {
    for (const metadata of [undefined, 'same-origin']) {
      const headers = { host, origin: 'http://' + host, 'content-type': 'application/json' };
      if (metadata) headers['sec-fetch-site'] = metadata;
      const response = await POST(new Request('http://localhost:3005/api/h1b-history', {
        method: 'POST', headers, body: JSON.stringify({ company: 'Fictional Local LLC' }),
      }));
      assert.equal(response.status, 200, host);
      assert.equal((await response.json()).status, 'index_missing');
    }
  }
});

test('H-1B history keeps cross-origin, opaque-origin, port and hostile Host requests blocked', async t => {
  const { POST } = await route(t);
  for (const headers of [
    { host: '127.0.0.1:3005', origin: 'https://attacker.example' },
    { host: '127.0.0.1:3005', origin: 'null' },
    { host: '127.0.0.1:3005', origin: 'http://127.0.0.1:3006' },
    { host: 'localhost:3005', origin: 'http://localhost:3005', 'sec-fetch-site': 'cross-site' },
    { host: 'attacker.example:3005', origin: 'http://attacker.example:3005', 'sec-fetch-site': 'same-origin' },
    { origin: 'http://127.0.0.1:3005' },
  ]) {
    const response = await POST(new Request('http://localhost:3005/api/h1b-history', {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ company: 'Fictional Local LLC' }),
    }));
    assert.equal(response.status, 403, JSON.stringify(headers));
    assert.equal((await response.json()).status, 'blocked');
  }
});
