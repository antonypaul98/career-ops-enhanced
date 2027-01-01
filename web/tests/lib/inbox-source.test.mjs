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

test('BambooHR is offered but only used when chosen, and the choice survives a shared link', () => {
  assert.ok(ATS_SOURCES.includes('bamboohr'));
  assert.ok(!DEFAULT_FILTERS.ats.includes('bamboohr'));
  assert.ok(!new URLSearchParams(filtersToParams(DEFAULT_FILTERS)).has('ats'));
  for (const ats of [[...ATS_SOURCES], ['greenhouse', 'lever', 'ashby', 'workday', 'bamboohr']]) {
    const link = new URLSearchParams(filtersToParams({ ...DEFAULT_FILTERS, ats }));
    assert.deepEqual(paramsToFilters(link).ats, ats);
  }
});
