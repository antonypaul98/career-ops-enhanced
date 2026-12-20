import test from 'node:test';
import assert from 'node:assert/strict';
import { antigravityPolicy, fenceAntigravityArgs } from '../../src/lib/antigravity-fencing.mjs';
import { parseAntigravityEvent, antigravityFailure } from '../../src/lib/antigravity-stream.mjs';
import { CAPS } from '../../src/lib/worker-capabilities.mjs';
import { isCliAllowedForCapabilities, fencingReport, isFencingNotice } from '../../src/lib/cli-fencing.mjs';
const parse = event => parseAntigravityEvent(JSON.stringify(event));

test('session policy denies mutations, shell, browser actions and MCP without changing global settings', () => {
  const policy = antigravityPolicy(CAPS.networkReadOnly);
  for (const tool of ['read_file(*)', 'read_url(*)', 'write_file(*)', 'command(*)', 'unsandboxed(*)', 'mcp(*)', 'execute_url(*)']) assert.ok(policy.permissions.deny.includes(tool));
  assert.deepEqual(policy.permissions.allow, []);
  assert.equal(policy.agentMode, '');
  assert.equal(policy.allowNonWorkspaceAccess, false);
  assert.equal(policy.enableTerminalSandbox, true);
  assert.equal(policy.toolPermission, 'request-review');
  assert.equal(policy.useG1Credits, false);
  assert.equal(policy.modelProvider, '');
  assert.ok(antigravityPolicy(CAPS.localReadOnly).permissions.deny.includes('read_url(*)'));
  assert.equal(isCliAllowedForCapabilities('antigravity', CAPS.workspaceWrite), false);
  assert.throws(() => antigravityPolicy(CAPS.workspaceWrite), /read-only/);
});

test('owned argv pins the reviewed native model, deadline, settings and disabled slash commands', () => {
  const args = fenceAntigravityArgs(['-p', 'PROMPT', '--output-format', 'stream-json'], CAPS.networkReadOnly);
  assert.equal(args[args.indexOf('--model') + 1], 'gemini-4-hydrogen-high');
  assert.equal(args[args.indexOf('--print-timeout') + 1], '600s');
  assert.ok(args.includes('--disable-slash-commands'));
  assert.deepEqual(JSON.parse(args[args.indexOf('--settings') + 1]), antigravityPolicy(CAPS.networkReadOnly));
  for (const bad of [[], ['-p', ''], ['-p', 'PROMPT', '--dangerously-skip-permissions'], ['-p', 'PROMPT', '--model', 'paid'], ['-p', 'PROMPT', '--settings', '{}'], ['-p', 'PROMPT', '--resume', 'existing']])
    assert.throws(() => fenceAntigravityArgs(bad, CAPS.localReadOnly), /Unsupported/);
});

test('native enforcement is not advertised as live-tested', () => {
  const report = fencingReport({ cliId: 'antigravity', cliName: 'Antigravity', capabilities: CAPS.networkReadOnly });
  assert.equal(report.level, 'partial'); assert.equal(isFencingNotice(report.notice), true);
  assert.match(report.notice, /unverified/);
});

test('init requires request-review and incremental private model/tool text is never forwarded', () => {
  assert.ok(parse({event:'init',init:{permission_mode:'auto'}}).error);
  assert.equal(parse({event:'init',init:{permission_mode:'request-review',model:'Gemini 4 Hydrogen (High)'}}).initialized, true);
  for (const step_type of ['agent_response', 'tool', 'reasoning']) {
    const result = parse({event:'step_update',step_update:{step_type,text_delta:'PRIVATE',tool_info:{parameters:'PRIVATE',output:'PRIVATE'}}});
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE/); assert.equal(result.text, undefined);
  }
});

test('only successful complete result emits a response, and usage is a total not a second delta', () => {
  const result = parse({event:'result',result:{status:'SUCCESS',response:'<<evaluation-json>>safe envelope',usage:{total_tokens:123}}});
  assert.equal(result.text, '<<evaluation-json>>safe envelope');
  assert.equal(result.completed, true); assert.equal(result.tokens, 123); assert.equal(result.tokensAreTotal, true); assert.equal(result.costUsd, null);
  for (const value of [{status:'ERROR',response:'partial'}, {status:'SUCCESS',response:''}, null]) assert.ok(parse({event:'result',result:value}).error);
  assert.equal(parseAntigravityEvent('invalid json'), null);
});

for (const [message, expected] of [
  ['RESOURCE_EXHAUSTED private-token', /usage limit/], ['Quota exhausted private-token', /usage limit/],
  ['429 private-token', /usage limit/], ['rate limit exceeded private-token', /usage limit/],
  ['Authentication failed private-token', /authentication/], ['permission denied private-token', /denied/],
  ['soft-denied private-token', /denied/], ['deadline exceeded private-token', /timed out/],
]) test('sanitized provider failure: ' + message.split(' private')[0], () => {
  assert.match(antigravityFailure(message), expected);
  const result = parse({event:'result',result:{status:'ERROR',error:message}});
  assert.match(result.error, expected); assert.doesNotMatch(result.error, /private-token/);
});

test('successful authentication and remaining allowance messages do not become fatal errors', () => {
  for (const value of ['Authentication successful', 'Quota remaining: 98%', 'Permission mode: request-review', 'Rate limit remaining: 10']) assert.equal(antigravityFailure(value), null);
});


test('native SUCCESS plus denied_actions can never publish even a plausible response', () => {
  const result = parse({event:'result',result:{status:'SUCCESS',response:'valid looking report',denied_actions:[{action:'read_file',display_name:'ReadFile'}]}});
  assert.match(result.error, /denied/); assert.equal(result.text, undefined);
  assert.ok(parse({event:'init',init:{model:'unapproved-paid-model',permission_mode:'request-review'}}).error);
});


test('stream accepts only reviewed init model names and stable ID', () => {
  for (const model of ['gemini-4-hydrogen-high', 'Gemini Hydrogen (High)', 'Gemini 4 Hydrogen (High)'])
    assert.equal(parse({event:'init',init:{permission_mode:'request-review',model}}).initialized,true);
  for (const model of ['gemini-4-hydrogen-high-paid', 'Gemini Hydrogen (Low)', 'Hydrogen', 'custom-paid', 'Future display name'])
    assert.ok(parse({event:'init',init:{permission_mode:'request-review',model}}).error);
});
