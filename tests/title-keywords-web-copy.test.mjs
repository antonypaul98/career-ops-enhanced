// The dashboard judges titles by the scanner's rule. Turbopack cannot import from
// outside web/, so it carries a copy, and a copy must not drift.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as yaml from 'js-yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skip = !existsSync(path.join(ROOT, 'web/src'));
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8').replaceAll('\r\n', '\n');

test('web/src/lib/title-keywords.mjs is the same file', { skip }, () => {
  assert.equal(read('web/src/lib/title-keywords.mjs'), read('title-keywords.mjs'));
});

test('the shipped starter keywords and example profile are recognised', { skip }, async () => {
  const { profileRoleKeywords, usesStarterKeywords } = await import('../web/src/lib/role-keywords.mjs');
  const starter = yaml.load(read('templates/portals.example.yml')).title_filter.positive;
  assert.equal(usesStarterKeywords(starter, starter), true);
  // Saved scans were once cut to 16 keywords.
  assert.equal(usesStarterKeywords(starter.slice(0, 16), starter), true);

  const example = yaml.load(read('config/profile.example.yml'));
  assert.equal(profileRoleKeywords(example, example).status, 'example');
  // What the dashboard's first save leaves behind: its roles over the example's archetypes.
  const saved = { ...example, candidate: { full_name: 'Test Person' }, target_roles: { ...example.target_roles, primary: ['Platform Engineer'] } };
  assert.deepEqual(profileRoleKeywords(saved, example).roles, ['Platform Engineer']);
});
