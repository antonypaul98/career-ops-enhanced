import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { dailyWorkflowFixture, postingUrl } from '../helpers/daily-workflow-fixture.mjs';
import { job } from '../helpers/posting-network-fixture.mjs';
import { antigravityContext } from '../../src/lib/antigravity-context.mjs';
import { parsePosting } from '../../src/lib/posting-snapshot.mjs';

test('backend context preserves scoring/target preferences but sends only approved candidate claims', async t => {
  const f = dailyWorkflowFixture('antigravity'); t.after(f.close);
  fs.writeFileSync(path.join(f.root, 'modes/_profile.md'), '# Profile\n## Your Target Roles\nPlatform Engineer preference\n## Private notes\nDO_NOT_SEND_THIS\n## Your Location Policy\nUS remote preferred\n');
  const context = await antigravityContext({ kind: 'evaluate', root: f.root, posting: parsePosting(JSON.stringify(job), postingUrl),
    lang: { evalModeFile: 'modes/oferta.md', output: 'en' } });
  assert.match(context.prompt, /Platform Engineer preference/);
  assert.match(context.prompt, /US remote preferred/);
  assert.match(context.prompt, /Scoring System/);
  assert.match(context.prompt, /Built Python ETL pipelines/);
  assert.match(context.prompt, /work authorization is unverified/);
  // The bundled evaluation mode only points to the batch schema. A tool-less
  // provider must get the actual keys in its instructions, not the job payload.
  const instructionsOnly = context.prompt.slice(0, context.prompt.indexOf('\n{"mode":'));
  assert.match(instructionsOnly, /final_decision: Apply, Consider, Research first, or Skip/);
  assert.match(instructionsOnly, /confidence: Low, Medium, or High/);
  assert.match(instructionsOnly, /work_auth: sponsors, not_needed, unstated, or no_sponsorship/);
  assert.match(instructionsOnly, /risk_summary: a YAML mapping/);
  assert.match(instructionsOnly, /score_evidence: a YAML mapping/);
  assert.match(instructionsOnly, /recommendation only. Never take that action/);
  assert.match(instructionsOnly, /Also include requirement_importance/);
  assert.doesNotMatch(context.prompt, /DO_NOT_SEND_THIS|synthetic@example.com|private_note|salary 123456/);
  assert.ok(Buffer.byteLength(context.prompt) < 500_000, 'ordinary full core instructions fit the bounded stdin invocation');
  context.verify();
  fs.appendFileSync(path.join(f.root, 'cv.md'), '\nchanged source');
  assert.throws(context.verify, /changed/);
});

test('blacklisted company or domain blocks context preparation before any model call', async t => {
  const f = dailyWorkflowFixture('antigravity'); t.after(f.close);
  for (const [entry, scope] of [['Example Co', 'company'], ['example.com', 'domain']]) {
    fs.writeFileSync(path.join(f.root, 'data/blacklist.md'), '| Company | Since | Scope | Reason |\n|---|---|---|---|\n| ' + entry + ' | 2026-01-01 | ' + scope + ' | fictional exclusion |\n');
    await assert.rejects(antigravityContext({ kind: 'evaluate', root: f.root, posting: parsePosting(JSON.stringify(job), postingUrl), lang: {} }), /excluded/);
  }
});

test('unreviewed claims are excluded and missing authority never falls back to raw CV', async t => {
  const f = dailyWorkflowFixture('antigravity'); t.after(f.close);
  f.profile.summary[0].review_status = 'needs_review'; f.profile.summary[0].text = 'Invented 900 percent revenue growth'; f.save();
  const input = { kind: 'evaluate', root: f.root, posting: parsePosting(JSON.stringify(job), postingUrl), lang: {evalModeFile:'modes/oferta.md',output:'en'} };
  assert.doesNotMatch((await antigravityContext(input)).prompt, /Invented 900 percent/);
  fs.rmSync(path.join(f.root, 'data/career-profile.yml'));
  await assert.rejects(antigravityContext(input), /authority|facts|template/i);
});
