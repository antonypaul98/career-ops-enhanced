import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reportDigest,
  prepareQualificationEvidence,
} from '../../src/lib/qualification-evidence.mjs';

const report = [
  '## Machine Summary',
  '```yaml',
  'requirement_importance:',
  '  - requirement: Apache Airflow',
  '    importance: critical',
  '    match: missing',
  '```',
].join('\n');

const input = {
  confirm: true,
  requirement: 'Apache Airflow',
  level: 'professional',
  context: 'Fictional company',
  duration: '6 months',
  experience: 'Maintained scheduled data pipelines.',
  reportDigest: reportDigest(report),
};

const check = changes =>
  prepareQualificationEvidence(
    { ...input, ...changes }, report, '001'
  );

test('accepts explicitly confirmed experience', () => {
  assert.equal(check({}).ok, true);
});

test('does not copy the JD into candidate claims', () => {
  assert.equal(
    check({}).options.claim,
    input.experience
  );
});

test('rejects unconfirmed experience', () => {
  assert.equal(check({ confirm: false }).ok, false);
});

test('rejects learning-only experience', () => {
  assert.equal(check({ level: 'learning' }).ok, false);
});

test('rejects no experience', () => {
  assert.equal(check({ level: 'none' }).ok, false);
});

test('rejects missing context or duration', () => {
  assert.equal(check({ context: '' }).ok, false);
  assert.equal(check({ duration: '' }).ok, false);
});

test('rejects stale report', () => {
  assert.equal(check({ reportDigest: 'old' }).ok, false);
});

test('rejects unknown requirement', () => {
  assert.equal(
    check({ requirement: 'Unrelated skill' }).ok,
    false
  );
});

test('keeps personal projects separate', () => {
  assert.equal(
    check({ level: 'project' }).options.kind,
    'project'
  );
});

test('rejects confidentiality-only claims', () => {
  assert.equal(
    check({ experience: 'its confidential' }).ok,
    false
  );
  assert.equal(
    check({ experience: 'Under NDA' }).ok,
    false
  );
});

test('accepts non-confidential technical responsibilities', () => {
  assert.equal(
    check({
      experience: 'Maintained Airflow DAGs and monitored task failures.'
    }).ok,
    true
  );
});
