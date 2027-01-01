import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceFromUrl } from '../../src/lib/inbox.ts';
import { ATS_SOURCES, DEFAULT_FILTERS, filtersToParams, paramsToFilters } from '../../src/lib/explore.ts';

test('an iCIMS role is labelled by its real host only', () => {
  assert.equal(sourceFromUrl('https://careers-acme.icims.com/jobs/1/engineer/job'), 'icims');
  for (const url of ['https://icims.com.evil.example/jobs/1', 'https://noticims.com/jobs/1']) assert.equal(sourceFromUrl(url), null);
});

test('a BambooHR role is labelled by its real host only', () => {
  assert.equal(sourceFromUrl('https://acme.bamboohr.com/careers/1'), 'bamboohr');
  for (const url of ['https://bamboohr.com.evil.example/careers/1', 'https://notbamboohr.com/careers/1']) assert.equal(sourceFromUrl(url), null);
});

test('SmartRecruiters is on for a new search and labelled by its real host only', () => {
  assert.ok(DEFAULT_FILTERS.ats.includes('smartrecruiters'));
  assert.equal(sourceFromUrl('https://jobs.smartrecruiters.com/ExampleCo/1-engineer'), 'smartrecruiters');
  for (const url of ['https://smartrecruiters.com.evil.example/a/1', 'https://notsmartrecruiters.com/a/1']) assert.equal(sourceFromUrl(url), null);
});

test('Rippling is offered but only used when chosen, and labelled by its real host only', () => {
  assert.ok(ATS_SOURCES.includes('rippling'));
  assert.ok(!DEFAULT_FILTERS.ats.includes('rippling'));
  assert.equal(sourceFromUrl('https://ats.rippling.com/example/jobs/1'), 'rippling');
  for (const url of ['https://ats.rippling.com.evil.example/a', 'https://www.rippling.com/careers']) assert.equal(sourceFromUrl(url), null);
});

test('BambooHR is offered but only used when chosen, and the choice survives a shared link', () => {
  assert.ok(ATS_SOURCES.includes('bamboohr'));
  assert.ok(!DEFAULT_FILTERS.ats.includes('bamboohr'));
  assert.ok(!new URLSearchParams(filtersToParams(DEFAULT_FILTERS)).has('ats'));
  for (const ats of [[...ATS_SOURCES], ['greenhouse', 'lever', 'ashby', 'workday', 'bamboohr']]) {
    const link = new URLSearchParams(filtersToParams({ ...DEFAULT_FILTERS, ats }));
    assert.deepEqual(paramsToFilters(link).ats, ats);
  }
});
