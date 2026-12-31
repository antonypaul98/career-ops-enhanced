// The ATS's own structured employment type must reach the conservative
// classifier for every provider that lists one. Synthetic payloads only.
import test from 'node:test';
import assert from 'node:assert/strict';
import ashby from '../providers/ashby.mjs';
import lever from '../providers/lever.mjs';
import { parseSmartRecruitersResponse } from '../providers/smartrecruiters.mjs';
import { explicitEmploymentType } from '../providers/_config-utils.mjs';
import { employmentVerdict } from '../lib/explore-qualifier.mjs';
import { formatLiveOfferLine } from '../scan-ats-full.mjs';

const boilerplate = 'We design reliable systems. Salaries for part-time roles will be prorated.';
const list = {
  ashby: types => ashby.fetch({ name: 'Fictional', careers_url: 'https://jobs.ashbyhq.com/fictional' }, {
    fetchJson: async () => ({ jobs: types.map((employmentType, i) => ({
      title: 'Platform Engineer', jobUrl: `https://jobs.ashbyhq.com/fictional/${i}`, descriptionPlain: boilerplate, employmentType })) }),
  }),
  lever: types => lever.fetch({ name: 'Fictional', careers_url: 'https://jobs.lever.co/fictional' }, {
    fetchJson: async () => types.map((commitment, i) => ({
      text: 'Platform Engineer', hostedUrl: `https://jobs.lever.co/fictional/${i}`, descriptionPlain: boilerplate, categories: { commitment } })),
  }),
  smartrecruiters: async types => parseSmartRecruitersResponse({ content: types.map((label, i) => ({
    id: String(i), name: 'Platform Engineer', typeOfEmployment: label === undefined ? undefined : { label } })) }, 'Fictional'),
};
const labels = {
  ashby: ['FullTime', 'PartTime', 'Contract', undefined],
  lever: ['Full-time', 'Part-time', 'Contractor', undefined],
  smartrecruiters: ['Full-time', 'Part-time', 'Contract', undefined],
};

for (const [name, fetchJobs] of Object.entries(list)) {
  test(`${name} carries only an explicit employment type into the scan verdict`, async () => {
    const jobs = await fetchJobs(labels[name]);
    assert.deepEqual(jobs.map(j => j.employmentType), labels[name]);
    assert.equal(Object.hasOwn(jobs[3], 'employmentType'), false);
    assert.deepEqual(jobs.map(j => JSON.parse(formatLiveOfferLine(j, name)).employmentType),
      ['full_time', 'unknown', 'unknown', 'unknown']);
  });
}

test('malformed employment metadata is dropped rather than coerced', () => {
  for (const value of [undefined, null, '', '  ', 7, {}, ['Full-time']]) {
    assert.deepEqual(explicitEmploymentType(value), {});
  }
  assert.deepEqual(explicitEmploymentType(null, ' Full time '), { employmentType: 'Full time' });
});

test('a part-time title contradicts structured full-time metadata', () => {
  assert.equal(employmentVerdict({ title: 'Part-time Systems Administrator', employmentType: 'FullTime' }), 'unknown');
});
