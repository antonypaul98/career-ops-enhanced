import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { antigravityToolHooks, installAntigravityToolGuard } from '../../src/lib/antigravity-tool-guard.mjs';
import { parseAntigravityEvent } from '../../src/lib/antigravity-stream.mjs';

test('native pre-tool command denies outbound, delegation and unknown tools without echoing private input', () => {
  const config = antigravityToolHooks()['career-ops-no-tools'].PreToolUse;
  assert.equal(config.length, 1);
  assert.equal(config[0].matcher, '*');
  const command = config[0].hooks[0].command;
  for (const name of ['search_web', 'read_url_content', 'open_browser_url', 'call_mcp_tool', 'invoke_subagent', 'future_tool']) {
    const input = JSON.stringify({ toolCall: { name, args: { query: 'PRIVATE_MARKER' } }, lastUserInput: 'PRIVATE_MARKER'.repeat(40000) });
    const result = spawnSync(command, { shell: true, input, encoding: 'utf8', timeout: 5000, maxBuffer: 4096 });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { decision: 'deny', reason: 'CAREER_OPS_TOOL_DENIED' });
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE_MARKER/);
  }
});

test('guard command cannot expand a hostile POSIX executable path', { skip: process.platform === 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-hook-quote-'));
  try {
    const alias = path.join(dir, "node '$NO_SUCH_VAR `false` $(false)");
    fs.symlinkSync(process.execPath, alias);
    const command = antigravityToolHooks({ execPath: alias })['career-ops-no-tools'].PreToolUse[0].hooks[0].command;
    const result = spawnSync(command, { shell: true, input: '{}', encoding: 'utf8', timeout: 5000 });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).decision, 'deny');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Windows command quotes spaces and refuses environment expansion or command terminators', () => {
  const command = antigravityToolHooks({ execPath: 'C:\\Program Files\\nodejs\\node.exe', platform: 'win32' })['career-ops-no-tools'].PreToolUse[0].hooks[0].command;
  assert.ok(command.startsWith('"C:\\Program Files\\nodejs\\node.exe" -e "'));
  for (const execPath of ['node%SECRET%', 'node!SECRET!', 'node" & command', 'node\ncommand'])
    assert.throws(() => antigravityToolHooks({ execPath, platform: 'win32' }), /Unsafe/);
});

for (const mode of ['changed', 'missing', 'directory-replaced']) test('guard ' + mode + ' blocks startup', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-hook-integrity-'));
  try {
    const verify = installAntigravityToolGuard(dir);
    verify();
    const file = path.join(dir, '.agents', 'hooks.json');
    if (mode === 'changed') fs.writeFileSync(file, '{}');
    else if (mode === 'missing') fs.unlinkSync(file);
    else { fs.rmSync(path.dirname(file), { recursive: true }); fs.writeFileSync(path.dirname(file), 'not a directory'); }
    assert.throws(verify, /guard changed.*No model was started/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('observed native successful search events are rejected before report publication', () => {
  for (const state of ['ACTIVE', 'DONE']) {
    const event = { event: 'step_update', step_update: { step_type: 'tool', step_index: 2, state,
      tool_name: 'search_web', tool_info: { parameters: { query: 'PRIVATE_MARKER' } } } };
    const parsed = parseAntigravityEvent(JSON.stringify(event));
    assert.match(parsed.error, /forbidden tool/);
    assert.doesNotMatch(JSON.stringify(parsed), /PRIVATE_MARKER/);
    assert.equal(parsed.text, undefined);
  }
});
