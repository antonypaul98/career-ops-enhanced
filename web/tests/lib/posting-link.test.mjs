import assert from 'node:assert/strict';
import test from 'node:test';
import { postingLinkHref } from '../../src/lib/posting-link.mjs';

test('keeps the exact HTTPS posting and supports a simple Markdown cell', () => {
  const url = 'https://jobs.example.com/job/ABC?ref=source&locale=en';
  assert.equal(postingLinkHref(url), url);
  assert.equal(postingLinkHref(`[View job](${url})`), url);
});

test('refuses malformed, credentialed, non-HTTPS and relative links', () => {
  for (const value of ['', '//example.com', 'https:///example.com', 'https://jobs.example.com/a b',
    'https://username@jobs.example.com/job', 'http://jobs.example.com', 'data:text/html,job',
    'https://jobs.example.com\\unsafe', 'javascript:alert(1)']) {
    assert.equal(postingLinkHref(value), '', value);
  }
});
