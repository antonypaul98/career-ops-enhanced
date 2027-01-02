// The example person in config/profile.example.yml must never pass for the user:
// not in a new profile, not on a résumé, and not unnoticed in an existing one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as yaml from 'js-yaml';
import { exampleLeftovers, starterProfile, withoutExample } from '../lib/example-profile.mjs';
import { loadResumeAuthority } from '../enhanced/resume-authority.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8').replaceAll('\r\n', '\n');
const example = yaml.load(read('config/profile.example.yml'));
// What the dashboard's first save used to write.
const inherited = () => ({
  ...structuredClone(example),
  candidate: { ...example.candidate, full_name: 'Test Person', email: 'test@example.org', location: 'Austin, TX' },
  target_roles: { ...example.target_roles, primary: ['Platform Engineer'] },
});

test('the dashboard copy is the same file', { skip: !existsSync(path.join(ROOT, 'web/src')) }, () => {
  assert.equal(read('web/src/lib/example-profile.mjs'), read('lib/example-profile.mjs'));
});

test('a new profile takes settings from the example and nothing about its person', () => {
  const starter = starterProfile(example);
  assert.deepEqual(starter, { language: example.language, spend_tier: example.spend_tier, cv: example.cv });
  assert.deepEqual(starterProfile({ ...example, new_section: { hobby: 'chess' } }), starter, 'an unknown section counts as personal');
  for (const empty of [null, undefined, 'text', []]) assert.deepEqual(starterProfile(empty), {});
});

test('an inherited profile lists the example person, and cleaning keeps the user', () => {
  const found = exampleLeftovers(inherited(), example).map((entry) => entry.path);
  for (const at of ['candidate.phone', 'candidate.linkedin', 'narrative.exit_story', 'narrative.proof_points',
    'target_roles.archetypes', 'compensation.minimum', 'location.visa_status', 'location.needs_sponsorship']) {
    assert.ok(found.includes(at), at);
  }
  for (const at of ['candidate.full_name', 'candidate.email', 'candidate.location', 'target_roles.primary']) assert.ok(!found.includes(at), at);

  const before = inherited();
  const cleaned = withoutExample(before, example);
  assert.deepEqual(before, inherited(), 'the input is not changed');
  assert.deepEqual(cleaned.target_roles, { primary: ['Platform Engineer'] });
  assert.equal(cleaned.candidate.full_name, 'Test Person');
  for (const section of ['narrative', 'compensation', 'location', 'cover_letter']) assert.ok(!(section in cleaned), section);
  assert.deepEqual(cleaned.language, example.language);
  assert.deepEqual(exampleLeftovers(cleaned, example), []);
});

test('every personal value in the shipped example is found', () => {
  const cleaned = withoutExample(example, example);
  const left = JSON.stringify({ ...cleaned, language: 0, spend_tier: 0, cv: 0 });
  assert.equal(left, JSON.stringify({ candidate: { wechat: '', photo: '', photo_style: 'rounded' }, language: 0, spend_tier: 0, cv: 0 }));
});

test('only the chosen entries are removed', () => {
  const profile = inherited();
  const found = exampleLeftovers(profile, example);
  const pick = found.filter((entry) => ['candidate.phone', 'narrative.proof_points'].includes(entry.path)).map((entry) => entry.id);
  const cleaned = withoutExample(profile, example, pick);
  assert.ok(!('phone' in cleaned.candidate));
  assert.ok(!('proof_points' in cleaned.narrative));
  assert.equal(cleaned.location.country, 'United States');
  assert.equal(withoutExample(profile, example, ['candidate.full_name="Test Person"']), profile, 'the user\'s own value cannot be named');
});

test('a user who shares only common values with the example is not told anything', () => {
  const profile = { candidate: { full_name: 'Test Person', location: 'San Francisco, CA' }, compensation: { currency: 'USD' },
    location: { country: 'United States', visa_status: 'No sponsorship needed', needs_sponsorship: false }, narrative: { superpowers: ['Cross-functional communication'] } };
  assert.deepEqual(exampleLeftovers(profile, example), []);
  assert.equal(withoutExample(profile, example), profile);
});

function fixture(profile) {
  const root = mkdtempSync(path.join(tmpdir(), 'example-profile-'));
  for (const dir of ['config', 'data']) mkdirSync(path.join(root, dir));
  const cv = ['# Test Person', '## Skills', '- Python'];
  writeFileSync(path.join(root, 'cv.md'), cv.join('\n'));
  writeFileSync(path.join(root, 'config/profile.yml'), yaml.dump(profile));
  writeFileSync(path.join(root, 'data/career-profile.yml'), yaml.dump({ schema_version: 1, candidate: {}, summary: [], experiences: [],
    projects: [], education: [], certifications: [],
    skills: [{ id: 'python', text: 'Python', review_status: 'verified', evidence: { source: 'cv.md', line: 3, quote: cv[2] } }] }));
  return root;
}

test('a résumé never prints the example person\'s contact details', () => {
  const root = fixture(inherited());
  try {
    const authority = loadResumeAuthority({ root, persona: { id: 'engineer', keywords: ['Python'] } });
    const identity = Object.fromEntries(authority.records.filter((r) => r.kind === 'identity').map((r) => [r.field, r.text]));
    assert.deepEqual(identity, { name: 'Test Person', email: 'test@example.org', location: 'Austin, TX' });
    // The scoring preview refuses to start when this list is not empty.
    assert.deepEqual(authority.excluded, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('doctor names a profile that still holds the example person, without blocking', () => {
  const env = { ...process.env };
  delete env.CAREER_OPS_PROFILE;
  for (const [profile, expected] of [[inherited(), true], [withoutExample(inherited(), example), false]]) {
    const root = fixture(profile);
    try {
      const run = spawnSync(process.execPath, [path.join(ROOT, 'doctor.mjs'), '--json', '--target', root], { cwd: ROOT, env, encoding: 'utf8' });
      const state = JSON.parse(run.stdout.trim().split('\n').pop());
      const entry = state.unpersonalized.find((item) => item.path === 'config/profile.yml');
      assert.equal(Boolean(entry), expected, run.stdout);
      if (expected) assert.match(entry.reason, /example person \(e\.g\. Phone/);
      assert.ok(!state.missing.includes('config/profile.yml'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});
