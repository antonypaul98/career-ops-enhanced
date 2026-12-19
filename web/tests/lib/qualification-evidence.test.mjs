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

test('rejects full confidentiality-only and no-experience answers', () => {
  for (const experience of [
    'I cannot disclose any details because this is confidential.',
    'I worked under an NDA and am not allowed to disclose my responsibilities.',
    'The work is proprietary and I cannot share details.',
    'I have no professional experience with Airflow.',
    'I’ve never used Airflow.',
    "I didn't use Airflow.",
    "I don't have any hands-on experience with Airflow.",
  ]) assert.equal(check({ experience }).ok, false, experience);
});

test('keeps actual non-confidential work even when an NDA is mentioned', () => {
  for (const experience of [
    'The client name is confidential, but I maintained weekly Airflow pipelines.',
    'I configured scheduled Airflow pipelines. Project details are under an NDA.',
  ]) assert.equal(check({ experience }).ok, true, experience);
});

test('rejects explicit zero experience before preparing a confirmed record', () => {
  assert.equal(check({ experience: 'I have zero professional experience with Airflow.' }).ok, false);
});

test('rejects refusal to provide details without separate work evidence', () => {
  assert.equal(check({ experience: 'I cannot provide details.' }).ok, false);
});

test('accepts separate concrete work after a refusal to provide details', () => {
  assert.equal(check({
    experience: 'I cannot provide details, but I maintained weekly Airflow pipelines.',
  }).ok, true);
});
