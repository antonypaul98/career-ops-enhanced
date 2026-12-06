import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareQualificationReports,
} from '../../src/lib/qualification-comparison.mjs';

function report(match, {
  url = 'https://example.com/job/1',
  jd = 'Experience with SQL and Python is required.',
  requirement = 'Python',
} = {}) {
  return [
    '# Evaluation: Fictional employer',
    '**URL:** ' + url,
    '## Machine Summary',
    '```yaml',
    'requirement_importance:',
    '  - requirement: SQL',
    '    importance: critical',
    '    match: strong',
    '  - requirement: ' + requirement,
    '    importance: high',
    '    match: ' + match,
    '```',
    '## Job Description (archived verbatim)',
    jd,
  ].join('\n');
}

test('calculates genuine percentage improvement', () => {
  assert.deepEqual(
    compareQualificationReports(
      report('missing'), report('strong')
    ),
    { before: 50, after: 100, improvement: 50 }
  );
});

test('preserves decreases instead of hiding them', () => {
  assert.equal(
    compareQualificationReports(
      report('strong'), report('partial')
    ).improvement,
    -25
  );
});

test('rejects comparison across different jobs', () => {
  assert.equal(
    compareQualificationReports(
      report('missing'),
      report('strong', {
        url: 'https://example.com/job/2'
      })
    ),
    null
  );
});

test('rejects changed job descriptions', () => {
  assert.equal(
    compareQualificationReports(
      report('missing'),
      report('strong', { jd: 'Different requirements.' })
    ),
    null
  );
});

test('rejects changed requirement lists', () => {
  assert.equal(
    compareQualificationReports(
      report('missing'),
      report('strong', { requirement: 'Spark' })
    ),
    null
  );
});

test('rejects a changed applicable denominator', () => {
  assert.equal(
    compareQualificationReports(
      report('missing'), report('na')
    ),
    null
  );
});

test('rejects incomplete reports', () => {
  assert.equal(
    compareQualificationReports(
      'Incomplete', report('strong')
    ),
    null
  );
});
