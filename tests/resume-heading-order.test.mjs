import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from '../web/tests/helpers/bound-cv-fixture.mjs';
import { loadResumeAuthority } from '../enhanced/resume-authority.mjs';
import { tailorBoundResume } from '../enhanced/evidence-tailor.mjs';
import { verifyBoundPayload } from '../enhanced/verify-resume.mjs';

test('opted-in starter headings bind two same-title jobs without mixing facts', t => {
  const f = fixture();
  t.after(f.close);
  const { root, lines, profile } = f;
  const config = join(root, 'config/profile.yml');
  const headings = ['Systems Engineer | Example North | Jun 2025–present',
    'Systems Engineer | Example South | Feb 2024–Jun 2025'];
  lines.splice(6, 0, '- Client: Example Client');
  headings.forEach((label, i) => {
    const line = i === 0 ? 5 : 10;
    lines[line - 1] = '### ' + label;
    Object.assign(profile.experiences[i], { label, evidence: { source: 'cv.md', line, quote: lines[line - 1] } });
  });
  profile.skills[0].evidence.line = 9;
  profile.experiences[1].facts[0].evidence.line = 11;
  f.save();
  writeFileSync(join(root, 'cv.md'), lines.join('\n'));
  const load = () => loadResumeAuthority({ root, persona: { id: 'general' } });
  const heading = (authority, id) => authority.records.find(r => r.ref === 'master_profile:' + id);
  assert.equal(heading(load(), 'employer').field_values.company, 'Systems Engineer');
  writeFileSync(config, 'resume:\n  experience_heading_order: role-company-dates\n');
  const authority = load();
  assert.equal(heading(authority, 'employer').field_values.company, 'Example North');
  assert.equal(heading(authority, 'other').field_values.company, 'Example South');
  assert.equal(heading(authority, 'employer').field_values.role, 'Systems Engineer');
  assert.equal(heading(authority, 'other').field_values.dates, 'Feb 2024–Jun 2025');

  const proposal = { persona_id: 'general', payload: { page_format: 'letter', summary: lines[2], experience: [
    { company: 'Example North', role: 'Systems Engineer', dates: 'Jun 2025–present', bullets: ['Built Python ETL pipelines.'] },
    { company: 'Example South', role: 'Systems Engineer', dates: 'Feb 2024–Jun 2025', bullets: ['Maintained SQL reporting.'] },
  ] }, bindings: { '/summary': 'master_profile:summary' } };
  for (const [i, id, fact] of [[0, 'employer', 'etl'], [1, 'other', 'sql']]) {
    for (const field of ['company', 'role', 'dates']) proposal.bindings[`/experience/${i}/${field}`] = 'master_profile:' + id;
    proposal.bindings[`/experience/${i}/bullets/0`] = 'master_profile:' + fact;
  }
  const tailor = p => tailorBoundResume({ proposal: p, authority });
  const result = tailor(proposal);
  assert.deepEqual(result.excluded, []);
  assert.equal(verifyBoundPayload({ audit: result, authority }).faithfulness.verdict, 'pass');

  const swapped = structuredClone(proposal);
  swapped.payload.experience[0].company = 'Systems Engineer';
  assert.ok(tailor(swapped).excluded.some(e => e.reason === 'unsupported-wording'));
  swapped.payload.experience[0].company = 'Example Client';
  assert.ok(tailor(swapped).excluded.some(e => e.reason === 'unsupported-wording'));
  const crossEmployer = structuredClone(proposal);
  crossEmployer.payload.experience[0].bullets[0] = 'Maintained SQL reporting.';
  crossEmployer.bindings['/experience/0/bullets/0'] = 'master_profile:sql';
  assert.ok(tailor(crossEmployer).excluded.some(e => e.reason === 'experience-context-mismatch'));
  const badSummary = structuredClone(proposal);
  badSummary.payload.summary = [lines[2]];
  badSummary.bindings['/summary/0'] = 'master_profile:summary';
  assert.ok(tailor(badSummary).excluded.some(e => e.path === '/summary/0' && e.reason === 'evidence-scope-mismatch'));
});
