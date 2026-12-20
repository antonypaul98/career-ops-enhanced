import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, getEventListeners } from 'node:events';
import { PassThrough } from 'node:stream';
import { verifyAntigravityBinary } from '../../src/lib/antigravity-probe.mjs';
import { createProcessTreeStopper } from '../../src/lib/process-tree.mjs';
import { ANTIGRAVITY_REQUIRED_FLAGS } from '../../src/lib/antigravity-fencing.mjs';

const help = ANTIGRAVITY_REQUIRED_FLAGS.map(flag => '  ' + flag + '  Description').join('\n');
const outputs = { '--version': '1.5.23', '--help': help, models: 'gemini-4-hydrogen-high\tGemini 4 Hydrogen (High)' };

// In-memory processes only. Neither spawn nor process.kill is used by this suite.
function fakeProcesses(behavior = (child, command) => {
  child.stdout.end(outputs[command]);
  child.emit('close', 0);
}) {
  const calls = [];
  const signals = [];
  const children = [];
  return {
    calls, signals, children,
    dependencies: {
      spawnFn(bin, args, options) {
        calls.push({ bin, args, options });
        const child = new EventEmitter();
        Object.assign(child, { pid: 100 + children.length, stdout: new PassThrough(), stderr: new PassThrough(),
          kill() { throw Error('Individual-process fallback must not be needed'); } });
        children.push(child);
        queueMicrotask(() => behavior(child, args[0]));
        return child;
      },
      createStopper(child, options) {
        assert.equal(options.graceMs, 250);
        assert.equal(options.waitTimeoutMs, 1000);
        return createProcessTreeStopper(child, { platform: 'darwin', graceMs: 2, killFn(pid, signal) {
          signals.push([pid, signal]);
          // The leader closes immediately, but the process group still needs
          // escalation before the verifier may settle or launch another probe.
          if (signal === 'SIGTERM') child.emit('close', null);
        } });
      },
    },
  };
}

test('valid metadata is verified asynchronously in order without a prompt', async () => {
  const fake = fakeProcesses();
  const controller = new AbortController();
  const env = { PATH: '/fictional/bin' };
  await verifyAntigravityBinary('/fictional/agy', { cwd: '/fictional/workspace', env, signal: controller.signal }, fake.dependencies);
  assert.deepEqual(fake.calls.map(call => call.args), [['--version'], ['--help'], ['models']]);
  for (const { bin, options } of fake.calls) {
    assert.equal(bin, '/fictional/agy');
    assert.equal(options.cwd, '/fictional/workspace');
    assert.equal(options.env, env);
    assert.deepEqual(options.stdio, ['ignore', 'pipe', 'pipe']);
    assert.equal(options.detached, process.platform !== 'win32');
    assert.equal(options.windowsHide, true);
  }
  assert.deepEqual(fake.signals, []);
  assert.deepEqual(getEventListeners(controller.signal, 'abort'), []);
});

test('1.5.24 metadata passes the same required checks', async () => {
  const fake = fakeProcesses((child, command) => {
    child.stdout.end(command === '--version' ? '1.5.24' : outputs[command]);
    child.emit('close', 0);
  });
  await verifyAntigravityBinary('/fictional/agy', {}, fake.dependencies);
  assert.deepEqual(fake.calls.map(call => call.args),
    [['--version'], ['--help'], ['models']]);
});

for (const [label, command, output, expectedCalls] of [
  ['unreviewed version', '--version', '1.5.25', 1],
  ['missing settings', '--help', help.replace('--settings', '--something'), 2],
  ['prose instead of declared flags', '--help', 'mentions ' + ANTIGRAVITY_REQUIRED_FLAGS.join(', '), 2],
  ['missing native quota model', 'models', 'custom-paid\tCustom paid model', 3],
]) test(label + ' fails closed without later commands', async () => {
  const fake = fakeProcesses((child, actual) => {
    child.stdout.end(actual === command ? output : outputs[actual]);
    child.emit('close', 0);
  });
  await assert.rejects(verifyAntigravityBinary('/fictional/agy', {}, fake.dependencies), /No model was started/);
  assert.equal(fake.calls.length, expectedCalls);
});

test('an already cancelled request starts no metadata process', async () => {
  const fake = fakeProcesses();
  const signal = AbortSignal.abort(new Error('PRIVATE cancellation reason'));
  await assert.rejects(verifyAntigravityBinary('/fictional/agy', { signal }, fake.dependencies), error =>
    error.name === 'AbortError' && /cancelled/.test(error.message) && !/PRIVATE/.test(error.message));
  assert.deepEqual(fake.calls, []);
  assert.deepEqual(getEventListeners(signal, 'abort'), []);
});

test('cancellation callback runs during a pending probe and awaits group cleanup', async () => {
  const fake = fakeProcesses(() => {});
  const controller = new AbortController();
  const pending = verifyAntigravityBinary('/fictional/agy', { signal: controller.signal }, fake.dependencies);
  setTimeout(() => controller.abort(new Error('PRIVATE cancellation reason')), 5);
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(fake.calls.length, 1);
  assert.deepEqual(fake.signals, [[-100, 'SIGTERM'], [-100, 'SIGKILL']]);
  assert.deepEqual(getEventListeners(controller.signal, 'abort'), []);
});

test('cancellation after a completed probe prevents the next command', async () => {
  const controller = new AbortController();
  const fake = fakeProcesses((child, command) => {
    child.stdout.end(outputs[command]);
    child.emit('close', 0);
    controller.abort();
  });
  await assert.rejects(verifyAntigravityBinary('/fictional/agy', { signal: controller.signal }, fake.dependencies), { name: 'AbortError' });
  assert.equal(fake.calls.length, 1);
});

test('cancellation during spawn still stops the returned process', async () => {
  const controller = new AbortController();
  const fake = fakeProcesses(() => {});
  const spawnFn = fake.dependencies.spawnFn;
  fake.dependencies.spawnFn = (...args) => {
    const child = spawnFn(...args);
    controller.abort();
    return child;
  };
  await assert.rejects(verifyAntigravityBinary('/fictional/agy', { signal: controller.signal }, fake.dependencies), { name: 'AbortError' });
  assert.equal(fake.calls.length, 1);
  assert.deepEqual(fake.signals, [[-100, 'SIGTERM'], [-100, 'SIGKILL']]);
});

test('one deadline covers all commands, even when each would finish within it', async () => {
  const timers = [];
  const fake = fakeProcesses((child, command) => {
    timers.push(setTimeout(() => { child.stdout.end(outputs[command]); child.emit('close', 0); }, 15));
  });
  try {
    await assert.rejects(verifyAntigravityBinary('/fictional/agy', { timeoutMs: 35 }, fake.dependencies), { name: 'TimeoutError' });
    assert.ok(fake.calls.length <= 3);
    assert.deepEqual(fake.signals.map(([, signal]) => signal), ['SIGTERM', 'SIGKILL']);
  } finally { timers.forEach(clearTimeout); }
});

test('a hung command times out and its process group is stopped', async () => {
  const fake = fakeProcesses(() => {});
  await assert.rejects(verifyAntigravityBinary('/fictional/agy', { timeoutMs: 5 }, fake.dependencies), { name: 'TimeoutError' });
  assert.deepEqual(fake.signals, [[-100, 'SIGTERM'], [-100, 'SIGKILL']]);
  assert.equal(fake.calls.length, 1);
});

test('stdout and stderr share the same byte limit and neither leaks in errors', async () => {
  const fake = fakeProcesses(child => {
    child.stdout.write('1.5.23');
    child.stderr.write('PRIVATE'.repeat(10));
  });
  await assert.rejects(verifyAntigravityBinary('/fictional/agy', { maxOutputBytes: 10 }, fake.dependencies), error =>
    /output limit/.test(error.message) && !/PRIVATE/.test(error.message));
  assert.deepEqual(fake.signals, [[-100, 'SIGTERM'], [-100, 'SIGKILL']]);
  assert.equal(fake.calls.length, 1);
});

test('output bytes accumulate across commands instead of resetting per process', async () => {
  const fake = fakeProcesses();
  const maxOutputBytes = Buffer.byteLength(outputs['--version'] + help) - 1;
  await assert.rejects(verifyAntigravityBinary('/fictional/agy', { maxOutputBytes }, fake.dependencies), /output limit/);
  assert.equal(fake.calls.length, 2);
  assert.deepEqual(fake.signals, [[-101, 'SIGTERM'], [-101, 'SIGKILL']]);
});

test('oversized output stops at the hard default budget', async () => {
  const fake = fakeProcesses(child => child.stdout.write('x'.repeat(128001)));
  await assert.rejects(verifyAntigravityBinary('/fictional/agy', { maxOutputBytes: Number.MAX_SAFE_INTEGER }, fake.dependencies), /output limit/);
  assert.equal(fake.calls.length, 1);
});

for (const mode of ['throw', 'error', 'exit']) test('sanitized launch failure: ' + mode, async () => {
  const fake = fakeProcesses(child => {
    child.stderr.write('PRIVATE diagnostic and credential');
    if (mode === 'error') { child.pid = undefined; child.emit('error', new Error('PRIVATE launch error')); }
    else child.emit('close', 1);
  });
  if (mode === 'throw') fake.dependencies.spawnFn = () => { throw Error('PRIVATE launch path'); };
  await assert.rejects(verifyAntigravityBinary('/fictional/agy', {}, fake.dependencies), error =>
    /No model was started/.test(error.message) && !/PRIVATE/.test(error.message));
  if (mode === 'exit') assert.deepEqual(fake.signals, [[-100, 'SIGTERM'], [-100, 'SIGKILL']]);
});

test('unconfirmed process-tree cleanup fails closed with sanitized detail', async () => {
  const fake = fakeProcesses(() => {});
  fake.dependencies.createStopper = () => ({ stop() {}, settled() {}, waitForStop() { return Promise.reject(Error('PRIVATE pid/path')); } });
  await assert.rejects(verifyAntigravityBinary('/fictional/agy', { timeoutMs: 5 }, fake.dependencies), error =>
    /cleanup could not be confirmed/.test(error.message) && !/PRIVATE/.test(error.message));
});

test('Windows cancellation awaits bounded taskkill tree cleanup', async () => {
  const fake = fakeProcesses(() => {});
  const killer = new EventEmitter();
  killer.ref = killer.unref = () => {};
  const calls = [];
  fake.dependencies.createStopper = (child, options) => createProcessTreeStopper(child, {
    ...options, platform: 'win32', spawnFn(bin, args) {
      calls.push([bin, args]);
      setTimeout(() => killer.emit('close', 0), 5);
      return killer;
    },
  });
  const controller = new AbortController();
  let settled = false;
  const pending = verifyAntigravityBinary('/fictional/agy', { signal: controller.signal }, fake.dependencies);
  pending.finally(() => { settled = true; }).catch(() => {});
  controller.abort();
  assert.equal(settled, false);
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(calls, [['taskkill', ['/PID', '100', '/T', '/F']]]);
  assert.equal(settled, true);
});


for (const label of ['Gemini Hydrogen (High)', 'Gemini 4 Hydrogen (High)', 'Future display name'])
  test('catalog identity is independent of display label: ' + label, async () => {
    const fake = fakeProcesses((child, command) => {
      child.stdout.end(command === 'models' ? 'gemini-4-hydrogen-high\t' + label : outputs[command]);
      child.emit('close', 0);
    });
    await verifyAntigravityBinary('/fictional/agy', {}, fake.dependencies);
    assert.deepEqual(fake.calls.map(c => c.args), [['--version'],['--help'],['models']]);
  });
for (const catalog of [
  'custom-paid\tGemini 4 Hydrogen (High)',
  'gemini-4-hydrogen-high-paid\tGemini Hydrogen (High)',
  'gemini-4-hydrogen-high',
  'gemini-4-hydrogen-high\t',
  'gemini-4-hydrogen-high\tOne\ngemini-4-hydrogen-high\tTwo',
]) test('rejects misleading or ambiguous model catalog: ' + JSON.stringify(catalog), async () => {
  const fake = fakeProcesses((child, command) => {
    child.stdout.end(command === 'models' ? catalog : outputs[command]); child.emit('close',0);
  });
  await assert.rejects(verifyAntigravityBinary('/fictional/agy', {}, fake.dependencies), /No model was started/);
});
