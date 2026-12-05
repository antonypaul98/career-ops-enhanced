import test from 'node:test';
import assert from 'node:assert/strict';
import {
  qualificationMatch,
  matchFromReport,
} from '../../src/lib/qualification-match.mjs';

const row = (requirement, match, importance = 'high') =>
  ({ requirement, match, importance });

test('full match is 100 percent', () => {
  assert.equal(
    qualificationMatch([row('SQL', 'strong')]).percentage,
    100
  );
});

test('partial match receives half credit', () => {
  assert.equal(
    qualificationMatch([
      row('SQL', 'strong'),
      row('Python', 'partial'),
    ]).percentage,
    75
  );
});

test('missing requirement receives zero credit', () => {
  assert.equal(
    qualificationMatch([row('Spark', 'missing')]).percentage,
    0
  );
});

test('not applicable requirements are excluded', () => {
  assert.equal(
    qualificationMatch([
      row('SQL', 'strong'),
      row('Other', 'na'),
    ]).percentage,
    100
  );
});

test('critical gaps appear first', () => {
  const result = qualificationMatch([
    row('Python', 'partial', 'preferred'),
    row('Spark', 'missing', 'critical'),
  ]);
  assert.equal(result.gaps[0].requirement, 'Spark');
});

test('missing or malformed data is not scored', () => {
  assert.equal(qualificationMatch([]), null);
  assert.equal(qualificationMatch(null), null);
  assert.equal(qualificationMatch([row('SQL', 'unknown')]), null);
  assert.equal(qualificationMatch([row('Other', 'na')]), null);
  assert.equal(matchFromReport('No report'), null);
});

test('duplicate requirements are rejected', () => {
  assert.equal(qualificationMatch([
    row('SQL', 'strong'),
    row('sql', 'missing'),
  ]), null);
});

test('reads existing Machine Summary format', () => {
  const report = [
    '## Machine Summary',
    '```yaml',
    'requirement_importance:',
    '  - requirement: SQL',
    '    importance: high',
    '    match: strong',
    '```',
  ].join('\n');

  assert.equal(matchFromReport(report).percentage, 100);
});
