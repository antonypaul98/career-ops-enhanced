// Scheduled sweeps must honour the same location and eligibility controls that
// the schedule form shows. Synthetic postings only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchesQualificationFilter } from '../scan-ats-full.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the core qualifier is an exact copy of the dashboard qualifier', () => {
  assert.equal(read('../lib/offer-qualification.mjs').split('\n').slice(3).join('\n'), read('../web/src/lib/explore-qualifier.mjs'));
});

test('US-only keeps explicit US locations and drops foreign or unstated ones', () => {
  const us = { us_only: true };
  for (const location of ['Remote - USA', 'Draper, UT', 'Media, Pennsylvania', 'United States']) {
    assert.equal(matchesQualificationFilter({ title: 'Engineer', location }, us), true, location);
  }
  for (const location of ['Remote - Poland · Remote - Romania', 'Remote - Mexico', 'Serbia', 'Remote', 'Worldwide', '', undefined]) {
    assert.equal(matchesQualificationFilter({ title: 'Engineer', location }, us), false, String(location));
  }
});

test('employment, sponsorship and clearance filters use posting evidence', () => {
  const job = { title: 'Engineer', location: 'Austin, TX', employmentType: 'Full-time' };
  assert.equal(matchesQualificationFilter(job, { employment_types: ['full_time'] }), true);
  assert.equal(matchesQualificationFilter({ ...job, employmentType: '' }, { employment_types: ['full_time'] }), false);
  assert.equal(matchesQualificationFilter(job, { require_sponsorship: true }), false);
  assert.equal(matchesQualificationFilter(job, { no_clearance: true }), false);
});

test('portals.yml without the filter behaves as before', () => {
  for (const filter of [undefined, null, {}, 'us']) assert.equal(matchesQualificationFilter({ location: 'Serbia' }, filter), true);
});
