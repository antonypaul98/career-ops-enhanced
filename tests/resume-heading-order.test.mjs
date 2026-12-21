import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as yaml from 'js-yaml';
import { loadResumeAuthority } from '../enhanced/resume-authority.mjs';

function headingFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'career-resume-headings-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  for (const dir of ['config', 'data']) mkdirSync(join(root, dir));
  const config = join(root, 'config/profile.yml');
  const lines = ['# Synthetic Candidate', '## Summary', 'Builds reliable data pipelines.',
    '## Experience', '### Systems Engineer | Example North | Jun 2025–present',
    '- Built Python ETL pipelines.', '- Client: Example Client',
    '### Systems Engineer | Example South | Feb 2024–Jun 2025',
    '- Maintained SQL reporting.', '## Skills', '- Python'];
  const evidence = line => ({ source: 'cv.md', line, quote: lines[line - 1] });
  const fact = (id, text, line) => ({ id, text, review_status: 'verified', evidence: evidence(line) });
  const experience = (id, line, bullet) => ({
    id, label: lines[line - 1].slice(4), review_status: 'verified', evidence: evidence(line), facts: [bullet],
  });
  const profile = {
    schema_version: 1, candidate: {},
    summary: [fact('summary', lines[2], 3)], skills: [fact('python', 'Python', 11)],
    certifications: [], projects: [], education: [],
    experiences: [
      experience('employer', 5, fact('etl', 'Built Python ETL pipelines.', 6)),
      experience('other', 8, fact('sql', 'Maintained SQL reporting.', 9)),
    ],
  };
  writeFileSync(config, '{}\n');
  writeFileSync(join(root, 'data/career-profile.yml'), yaml.dump(profile));
  writeFileSync(join(root, 'cv.md'), lines.join('\n'));
  return { root, lines, config };
}

test('opted-in starter headings bind company, role and dates in core-only installs', t => {
  const { root, config } = headingFixture(t);
  const load = () => loadResumeAuthority({ root, persona: { id: 'general' } });
  const heading = (authority, id) => authority.records.find(r => r.ref === 'master_profile:' + id);
  assert.equal(heading(load(), 'employer').field_values.company, 'Systems Engineer');
  writeFileSync(config, 'resume:\n  experience_heading_order: role-company-dates\n');
  const authority = load();
  assert.equal(heading(authority, 'employer').field_values.company, 'Example North');
  assert.equal(heading(authority, 'other').field_values.company, 'Example South');
  assert.equal(heading(authority, 'employer').field_values.role, 'Systems Engineer');
  assert.equal(heading(authority, 'other').field_values.dates, 'Feb 2024–Jun 2025');
});

test('bound résumé rejects swapped headings, client substitution and cross-employer facts', {
  // C05's shared boundary implementation is shipped with the optional dashboard.
  skip: !existsSync(new URL('../web/src/', import.meta.url)) && 'optional dashboard is not installed',
}, async t => {
  const { tailorBoundResume } = await import('../enhanced/evidence-tailor.mjs');
  const { verifyBoundPayload } = await import('../enhanced/verify-resume.mjs');
  const { root, lines, config } = headingFixture(t);
  writeFileSync(config, 'resume:\n  experience_heading_order: role-company-dates\n');
  const authority = loadResumeAuthority({ root, persona: { id: 'general' } });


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
