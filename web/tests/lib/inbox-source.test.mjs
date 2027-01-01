import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceFromUrl } from '../../src/lib/inbox.ts';

test('an iCIMS role is labelled by its real host only', () => {
  assert.equal(sourceFromUrl('https://careers-acme.icims.com/jobs/1/engineer/job'), 'icims');
  for (const url of ['https://icims.com.evil.example/jobs/1', 'https://noticims.com/jobs/1']) assert.equal(sourceFromUrl(url), null);
});
