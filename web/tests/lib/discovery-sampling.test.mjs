import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sampleCompanies } from '../../../scan-ats-full.mjs';

test('Explore opts into existing bounded sampling, never resumable/persistent scans', () => {
  const source = fs.readFileSync(new URL('../../src/lib/core/scan.ts', import.meta.url), 'utf8');
  assert.match(source, /"--dry-run"/);
  assert.match(source, /"--include-seen"/);
  assert.match(source, /"--shuffle"/);
  assert.doesNotMatch(source, /"--resume"/);
});

test('sampling can reach beyond company 2000 without duplicates or mutating the dataset', () => {
  const companies = Array.from({length:4000}, (_, i) => i);
  const random = Math.random;
  try {
    Math.random = () => 0.75;
    const selected = sampleCompanies(companies, 150, true);
    assert.equal(selected.length, 150);
    assert.equal(new Set(selected).size, 150);
    assert.ok(selected.some(i => i >= 2000));
    assert.deepEqual(companies, Array.from({length:4000}, (_, i) => i));
    assert.deepEqual(sampleCompanies(companies, 150), companies.slice(0,150));
  } finally { Math.random = random; }
});

test('Explore checks for a copy from another source before it lists an offer', () => {
  const source = fs.readFileSync(new URL('../../src/lib/core/scan.ts', import.meta.url), 'utf8');
  const check = source.indexOf('if (isCopy(o, source))');
  assert.ok(check > 0 && check < source.indexOf('offers.push(offer)'));
  assert.match(source, /merged\.matches - sink\.copies\.size/);
});
