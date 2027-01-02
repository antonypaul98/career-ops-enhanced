// Opt-in production HTTP acceptance. Build first with BUILD_DIST=.next-daily-check
// npm run build, then DAILY_ROUTE_ACCEPTANCE=1 node --test this file. No model,
// employer request, application package, submission or real user data is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { dailyWorkflowFixture, metadata, postingUrl, report, webRoot } from '../helpers/daily-workflow-fixture.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
async function until(check, message, timeout = 10_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await check()) return; await sleep(50); }
  assert.fail(message);
}

for (const cliId of ['claude', 'antigravity']) test(cliId + ': daily evaluation → canonical tracker → C05 PDF → read-only HTTP review', {
  skip: process.env.DAILY_ROUTE_ACCEPTANCE !== '1', timeout: 150_000,
}, async t => {
  const f = dailyWorkflowFixture(cliId);
  f.env.CAREER_OPS_ENABLE_QUALIFICATION_WRITES = '1';
  let server;
  let logs = '';
  const local = name => path.join(f.root, name);
  const initialTracker = fs.readFileSync(local('data/applications.md'));
  const keep = process.env.DAILY_KEEP_ROOT === '1';
  const stop = async () => {
    if (!server || server.exitCode !== null || server.signalCode !== null) return;
    const closed = once(server, 'close');
    server.kill('SIGTERM');
    const force = setTimeout(() => server.kill('SIGKILL'), 5000);
    try { await closed; } finally { clearTimeout(force); }
  };
  t.after(async () => {
    await stop();
    if (keep) console.log('DAILY_FIXTURE_ROOT=' + f.root);
    else f.close();
  });
  assert.ok(fs.existsSync(path.join(webRoot, f.env.BUILD_DIST, 'BUILD_ID')),
    'Build the production server first: BUILD_DIST=.next-daily-check npm run build (inside web/).');

  // Fail closed if any writable fixture directory accidentally points at a user checkout.
  for (const name of ['data', 'config', 'reports', 'output', 'batch', 'templates', 'modes', 'jds']) {
    assert.equal(fs.lstatSync(local(name)).isSymbolicLink(), false, name + ' must be isolated');
    assert.ok(fs.realpathSync(local(name)).startsWith(f.root + path.sep));
  }
  for (const key of ['CAREER_OPS_TRACKER', 'CAREER_OPS_DATA_DIR', 'CAREER_OPS_PROFILE',
    'CAREER_OPS_PDF_INDEX', 'CAREER_OPS_ADDITIONS', 'CAREER_OPS_REPORTS_DIR', 'CAREER_OPS_BATCH_STATE']) {
    assert.equal(f.env[key], undefined, key + ' must not escape the fictional fixture');
  }
  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const base = 'http://127.0.0.1:' + port;
  const start = async () => {
    server = spawn(process.execPath, ['--import', './tests/helpers/posting-network-fixture.mjs', 'node_modules/next/dist/bin/next', 'start', '-p', String(port), '--hostname', '127.0.0.1'], {
      cwd: webRoot, env: f.env, stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout.on('data', chunk => { logs += chunk; });
    server.stderr.on('data', chunk => { logs += chunk; });
    await until(async () => {
      if (server.exitCode !== null) assert.fail('Production server exited: ' + logs);
      try { return (await fetch(base + '/api/run', { signal: AbortSignal.timeout(1000) })).status === 405; }
      catch { return false; }
    }, 'Production server failed to start: ' + logs, 20_000);
  };
  await start();
  await t.test('local sponsorship lookup uses the isolated data-root index and cache', async () => {
    const query = () => fetch(base + '/api/h1b-history', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ company: 'Fictional Local LLC' }),
    });
    assert.equal((await (await query()).json()).status, 'index_missing');
    fs.mkdirSync(local('data/h1b'), { recursive: true });
    fs.writeFileSync(local('data/h1b/index.ndjson.gz'), gzipSync(JSON.stringify({
      k: 'fictional-local', n: 'Fictional Local LLC', filed: 42, cert: 30,
      first: 2024, last: 2026, pwd: 0, perm: 0,
    }) + '\n'));
    const response = await query();
    assert.equal(response.status, 200);
    const history = await response.json();
    assert.equal(history.status, 'matched');
    assert.equal(history.lca, 42);
    assert.ok(fs.readdirSync(local('data/cache/h1b')).some(name => name.endsWith('.json')),
      'lookup cache belongs beside the isolated data, never in the installed code checkout');
    assert.match(history.note, /not approval/);
    assert.deepEqual(fs.readFileSync(local('data/applications.md')), initialTracker);
  });
  const setBehavior = name => {
    fs.rmSync(local('worker.pid'), { force: true });
    fs.writeFileSync(local('behavior'), name);
  };
  const request = (kind = 'evaluate', input = postingUrl) => fetch(base + '/api/run', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind, input, cliId }), signal: AbortSignal.timeout(60_000),
  });
  const run = async (kind, input) => {
    const response = await request(kind, input);
    assert.equal(response.status, 200, await response.clone().text());
    const raw = await response.text();
    return { raw, events: raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) };
  };
  if (cliId === 'claude') await t.test('absent Antigravity cannot fall back to the installed provider', async () => {
    const response = await fetch(base + '/api/run', {
      method: 'POST', headers: {'content-type':'application/json'},
      body: JSON.stringify({kind:'evaluate',input:postingUrl,cliId:'antigravity'}),
    });
    assert.equal(response.status, 404);
    assert.equal(fs.existsSync(local('launches.jsonl')), false);
    assert.deepEqual(fs.readFileSync(local('data/applications.md')), initialTracker);
  });
  const launches = () => fs.existsSync(local('launches.jsonl'))
    ? fs.readFileSync(local('launches.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
  const files = (directory, depth = 0) => {
    assert.ok(depth < 10, 'Unexpected fixture directory nesting');
    if (!fs.existsSync(directory)) return [];
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      const file = path.join(directory, entry.name);
      assert.equal(entry.isSymbolicLink(), false, 'Mutable fixture must not contain symlinks');
      return entry.isDirectory() ? files(file, depth + 1) : [file];
    }).sort();
  };
  const noEvaluation = () => {
    assert.deepEqual(fs.readFileSync(local('data/applications.md')), initialTracker);
    assert.equal(fs.existsSync(local('applications.md')), false);
    assert.deepEqual(files(local('reports')), [], 'No report or reservation may remain');
    assert.deepEqual(files(local('batch')), [], 'No tracker addition may remain');
    assert.deepEqual(files(local('output')), [], 'Failed evaluations cannot generate output');
  };
  const pipeline = async () => {
    const response = await fetch(base + '/api/pipeline');
    assert.equal(response.status, 200);
    return response.json();
  };
  const noSubmission = () => {
    assert.equal(fs.existsSync(local('data/private')), false, 'PDF review must never prepare an application package');
    assert.equal(fs.existsSync(local('data/status-log.tsv')), false, 'No application lifecycle transition may be written');
    const tracker = fs.existsSync(local('data/applications.md')) ? fs.readFileSync(local('data/applications.md'), 'utf8') : '';
    assert.doesNotMatch(tracker, /\|\s*Applied\s*\|/);
    for (const file of files(local('data'))) {
      assert.doesNotMatch(path.basename(file), /(?:submission|submit-approval|browser-approved|receipt)/i);
    }
  };

  if (cliId === 'antigravity') {
    await t.test('cancelled preflight stays responsive, holds duplicate guard, terminates probe without inference', async () => {
      setBehavior('preflight-hold');
      const abort = new AbortController();
      const pending = fetch(base + '/api/run', { method: 'POST', headers: {'content-type':'application/json'},
        body: JSON.stringify({kind:'evaluate',input:postingUrl,cliId}), signal: abort.signal }).catch(error => error);
      await until(() => fs.existsSync(local('preflight.pid')), 'Fake preflight never started');
      const pid = Number(fs.readFileSync(local('preflight.pid'), 'utf8'));
      assert.equal((await fetch(base + '/api/pipeline', { signal: AbortSignal.timeout(1000) })).status, 200);
      assert.equal((await request()).status, 409);
      abort.abort(); await pending;
      await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 'Cancelled preflight remained alive');
      assert.equal(launches().length, 0); noEvaluation();
    });
    await t.test('source changes during preflight block inference and publication', async () => {
      const cv = fs.readFileSync(local('cv.md'));
      try {
        setBehavior('preflight-stale');
        // The leader can exit before bounded process-tree cleanup finishes.
        // The guard must stay held until that cleanup completes, then allow
        // exactly one new preflight (which changes the source, never infers).
        let response;
        await until(async () => {
          response = await request();
          return response.status !== 409;
        }, 'Cancelled preflight never released the duplicate guard');
        assert.equal(response.status, 500, await response.clone().text());
        assert.match(await response.text(), /changed|source/i);
        assert.equal(launches().length, 0); noEvaluation();
      } finally { fs.writeFileSync(local('cv.md'), cv); }
    });
    await t.test('backend refuses private posting URLs without model calls', async () => {
      setBehavior('valid');
      const response = await request('evaluate', 'https://127.0.0.1/private');
      assert.equal(response.status, 500);
      assert.equal(launches().length, 0); noEvaluation();
    });
  }
  for (const behavior of ['invalid', 'provider-error', 'exit-failure', 'stale', ...(cliId === 'antigravity' ? ['changed-posting', 'ambiguous-archive', 'denied-success', 'tool-success', 'no-init', 'no-result', 'duplicate-result', 'wrong-mode', 'quota-hold', 'auth-hold', 'permission-hold', 'timeout-hold'] : [])]) {
    await t.test(behavior + ' evaluation leaves no canonical work', async () => {
      const cv = fs.readFileSync(local('cv.md'));
      setBehavior(behavior);
      try {
        const { events, raw } = await run();
        assert.ok(events.some(event => event.type === 'error'), raw + '\n' + logs);
        assert.ok(!events.some(event => event.type === 'done'), raw);
        if (behavior === 'stale') assert.match(raw, /changed|source/i);
        assert.doesNotMatch(raw, /Synthetic candidate facts only|work_auth:|<<evaluation-report>>/,
          'Sealed report must remain private in streamed logs');
        noEvaluation();
        if (behavior.endsWith('-hold')) {
          assert.doesNotMatch(raw, /PRIVATE/);
          const pid = Number(fs.readFileSync(local('worker.pid'), 'utf8'));
          await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 'Provider failure left a running worker');
        }
      } finally { fs.writeFileSync(local('cv.md'), cv); }
    });
  }

  await t.test('same URL cannot launch twice; cancellation kills worker and leaves no writes', async () => {
    setBehavior('hold');
    const before = launches().length;
    const response = await request();
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    try {
      await reader.read();
      await until(() => fs.existsSync(local('worker.pid')), 'Held worker did not start');
      assert.equal(launches().length, before + 1);
      const duplicate = await request('evaluate', postingUrl + '?utm_source=acceptance');
      assert.equal(duplicate.status, 409, await duplicate.text());
      assert.equal(launches().length, before + 1, 'Duplicate request cannot invoke a second worker');
    } finally { await reader.cancel(); }
    const pid = Number(fs.readFileSync(local('worker.pid'), 'utf8'));
    await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 'Cancelled worker remained alive');
    noEvaluation();
  });

  let reportNum;
  let reportFile;
  let applicationNum;
  let trackerAfterEvaluation;
  await t.test('validated evaluation uses real reservation and canonical merge, then returns its score', async () => {
    setBehavior(cliId === 'antigravity' ? 'rewritten-archive' : 'valid');
    const { events, raw } = await run();
    assert.ok(!events.some(event => event.type === 'error'), raw + '\n' + logs);
    const done = events.find(event => event.type === 'done');
    assert.ok(done?.evaluation, raw + '\n' + logs);
    reportNum = done.evaluation.reportNum;
    assert.match(reportNum, /^\d{3,}$/);
    assert.deepEqual(done.evaluation, { score: metadata.score, note: metadata.note, reportNum });
    assert.ok(events.findIndex(event => event.type === 'status' && /merged tracker/.test(event.label)) < events.indexOf(done));
    assert.doesNotMatch(raw, /Synthetic candidate facts only|work_auth:|<<evaluation-report>>/);
    const reports = files(local('reports'));
    assert.equal(reports.length, 1, 'Reservation sentinel must be released');
    reportFile = reports[0];
    assert.equal(fs.readFileSync(reportFile, 'utf8'), report);
    assert.match(path.basename(reportFile), new RegExp('^' + reportNum + '-example-co-\\d{4}-\\d{2}-\\d{2}\\.md$'));
    const additions = files(local('batch/tracker-additions/merged'));
    assert.equal(additions.length, 2, 'Real merge-tracker must archive the processed TSV and its source guard');
    const archivedTsv = additions.find(file => file.endsWith('.tsv'));
    assert.ok(archivedTsv);
    assert.ok(additions.includes(archivedTsv + '.sources.json'));
    assert.match(fs.readFileSync(archivedTsv, 'utf8'), /\tEvaluated\t2\.5\/5\t/);
    assert.equal(fs.existsSync(local('applications.md')), false, 'Only canonical data/applications.md may be created');
    trackerAfterEvaluation = fs.readFileSync(local('data/applications.md'), 'utf8');
    assert.match(trackerAfterEvaluation, /\.\.\/reports\//, 'Canonical merge must make report links tracker-relative');
    const { applications } = await pipeline();
    assert.equal(applications.length, 1);
    assert.equal(applications[0].score, '2.5/5');
    assert.equal(applications[0].status, 'Evaluated');
    assert.equal(applications[0].pdf, '❌');
    applicationNum = applications[0].n;
    assert.equal(String(applicationNum), '1');

    // The dashboard starts a PDF by tracker row id. Re-evaluation keeps that
    // row but links a new report, so the two ids must remain distinct below.
    if (cliId === 'antigravity') setBehavior('omitted-archive');
    const post = (route, json) => fetch(base + route, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify(json),
    });
    const digest = sha256(report);
    const evidence = {
      reportId: String(applicationNum), requirement: 'Python pipelines',
      level: 'professional', context: 'Fictional Local LLC', duration: '6 months',
      experience: 'Maintained scheduled Python data pipelines.',
      reportDigest: digest,
    };
    const vault = local('data/career-evidence.yml');
    const untouchedVault = fs.readFileSync(vault);
    const rejected = await post('/api/qualification-evidence', { ...evidence, confirm: false });
    assert.equal(rejected.status, 400, await rejected.clone().text());
    const ndaOnly = await post('/api/qualification-evidence', {
      ...evidence, confirm: true, experience: 'I cannot disclose details because this is confidential.',
    });
    assert.equal(ndaOnly.status, 400, await ndaOnly.clone().text());
    assert.deepEqual(fs.readFileSync(vault), untouchedVault);
    const accepted = await post('/api/qualification-evidence', { ...evidence, confirm: true });
    assert.equal(accepted.status, 200, await accepted.clone().text());
    assert.deepEqual(await accepted.json(), {
      ok: true, message: 'Confirmed experience saved.',
      requiresReevaluation: true, scoreChanged: false,
    });
    assert.match(fs.readFileSync(local('data/career-evidence.yml'), 'utf8'), /Maintained scheduled Python data pipelines/);
    assert.equal(fs.readFileSync(reportFile, 'utf8'), report);
    const revisedReport = report.replace('match: missing', 'match: partial');
    const sealed = fs.readFileSync(local('evaluation.txt'), 'utf8');
    assert.ok(sealed.includes('match: missing'));
    fs.writeFileSync(local('evaluation.txt'), sealed.replace('match: missing', 'match: partial'));
    const reevaluated = await run();
    assert.ok(!reevaluated.events.some(event => event.type === 'error'), reevaluated.raw + '\n' + logs);
    const updated = reevaluated.events.find(event => event.type === 'done')?.evaluation;
    assert.ok(updated, reevaluated.raw + '\n' + logs);
    if (cliId === 'antigravity') assert.equal(launches().at(-1).includesNewConfirmedExperience, true,
      'Newly confirmed evidence must reach the isolated evaluator prompt');
    assert.equal(launches().at(-1).namesTargetRoles, true, 'Scoring must be told the target roles saved in the profile');
    assert.equal(updated.reportNum, '002');
    reportNum = updated.reportNum;
    assert.deepEqual(updated, { score: metadata.score, note: metadata.note, reportNum });
    const currentReports = files(local('reports'));
    assert.equal(currentReports.length, 2, 'Both completed evaluations survive without reservation sentinels');
    reportFile = currentReports.find(file => path.basename(file).startsWith(reportNum + '-'));
    assert.ok(reportFile);
    assert.equal(fs.readFileSync(reportFile, 'utf8'), revisedReport);
    const compared = await post('/api/qualification-comparison', {
      reportId: String(applicationNum), beforeNum: '001', afterNum: '002', digest,
    });
    assert.equal(compared.status, 200, await compared.clone().text());
    assert.deepEqual(await compared.json(), { ok: true, comparable: true, before: 0, after: 50, improvement: 50 });
    const current = (await pipeline()).applications;
    assert.equal(current.length, 1, 'Re-evaluation updates the existing posting, never duplicates it');
    assert.equal(current[0].n, applicationNum);
    assert.match(current[0].report, /\[002\]\(.*\/002-/);
    assert.equal(current[0].pdf, '❌');
    trackerAfterEvaluation = fs.readFileSync(local('data/applications.md'), 'utf8');
    noSubmission();
  });
  assert.ok(reportNum, 'A successful evaluation is required for the PDF acceptance');

  await t.test('Applied requires verified receipt and cannot be set by review', async () => {
    const before=fs.readFileSync(local('data/applications.md'));
    const { applications }=await pipeline();
    const response=await fetch(base+'/api/status',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({n:applications[0].n,status:'Applied'})});
    assert.equal(response.status,409,await response.text());
    assert.deepEqual(fs.readFileSync(local('data/applications.md')),before);
  });

  await t.test('server restart reloads the confirmed score and report from disk', async () => {
    await stop();
    await start();
    const { applications } = await pipeline();
    assert.equal(applications.length, 1);
    assert.equal(applications[0].company, metadata.company);
    assert.equal(applications[0].role, metadata.role);
    assert.equal(applications[0].score, '2.5/5');
    assert.equal(applications[0].status, 'Evaluated');
    assert.match(applications[0].report, new RegExp(reportNum));
    assert.equal(fs.readFileSync(reportFile, 'utf8'), report.replace('match: missing', 'match: partial'));
    assert.match(fs.readFileSync(local('data/career-evidence.yml'), 'utf8'), /Maintained scheduled Python data pipelines/);
    assert.equal(fs.readFileSync(local('data/applications.md'), 'utf8'), trackerAfterEvaluation);
  });

  await t.test('unsupported C05 wording cannot mark the tracker or publish a PDF', async () => {
    setBehavior('pdf-unsupported');
    const { events, raw } = await run('pdf', applicationNum);
    assert.ok(events.some(event => event.type === 'error'), raw);
    assert.ok(!events.some(event => event.type === 'done'), raw);
    assert.equal(files(local('output')).filter(file => file.endsWith('.pdf')).length, 0);
    assert.equal(fs.readFileSync(local('data/applications.md'), 'utf8'), trackerAfterEvaluation);
  });

  let pdfFile;
  let pdfBytes;
  await t.test('bound C05 proposal renders a real Playwright PDF and enters the read-only queue', async () => {
    setBehavior('pdf-valid');
    const { events, raw } = await run('pdf', applicationNum);
    assert.ok(!events.some(event => event.type === 'error'), raw + '\n' + logs);
    assert.ok(events.some(event => event.type === 'done'), raw + '\n' + logs);
    const pdfs = files(local('output')).filter(file => file.endsWith('.pdf'));
    assert.equal(pdfs.length, 1);
    pdfFile = pdfs[0];
    pdfBytes = fs.readFileSync(pdfFile);
    assert.equal(pdfBytes.subarray(0, 5).toString(), '%PDF-');
    assert.ok(pdfBytes.length > 1000, 'Renderer must produce real PDF bytes');
    const evidence = JSON.parse(fs.readFileSync(pdfFile + '.evidence.json', 'utf8'));
    assert.equal(evidence.pdf_sha256, sha256(pdfBytes));
    assert.match(evidence.snapshot.authority_sha256, /^[a-f0-9]{64}$/);
    const indexed = fs.readFileSync(local('data/pdf-index.tsv'), 'utf8');
    assert.ok(indexed.includes(path.relative(f.root, pdfFile)));
    assert.match(indexed, /^002\t/m, 'PDF index uses the linked report, not tracker row 1');
    assert.doesNotMatch(indexed, /^(?:1|001)\t/m);
    const before = sha256(fs.readFileSync(local('data/applications.md')));
    const review = await fetch(base + '/api/review-pdf?n=' + reportNum);
    assert.equal(review.status, 200);
    assert.equal(review.headers.get('content-type'), 'application/pdf');
    assert.equal(review.headers.get('cache-control'), 'no-store');
    assert.equal(sha256(Buffer.from(await review.arrayBuffer())), sha256(pdfBytes));
    const page = await (await fetch(base + '/approvals')).text();
    assert.match(page, /Tailored PDF review queue/);
    assert.match(page, /Inspect verified PDF/);
    assert.match(page, /No approval packages yet/);
    assert.ok(page.includes(evidence.pdf_sha256));
    assert.ok(page.includes('/api/review-pdf?n=' + reportNum));
    assert.equal(sha256(fs.readFileSync(local('data/applications.md'))), before, 'Review GETs must never mutate the tracker');
    const { applications } = await pipeline();
    assert.equal(applications[0].n, applicationNum);
    assert.match(applications[0].report, /\[002\]\(.*\/002-/);
    assert.equal(applications[0].status, 'Evaluated');
    assert.equal(applications[0].pdf, '✅');
    assert.equal(applications[0].score, '2.5/5');
    noSubmission();
  });
  assert.ok(pdfFile, 'A generated PDF is required for the tamper acceptance');

  await t.test('changed PDF bytes are rejected by both review surfaces', async () => {
    const tracker = fs.readFileSync(local('data/applications.md'));
    try {
      fs.appendFileSync(pdfFile, '\nSynthetic tamper marker\n');
      const review = await fetch(base + '/api/review-pdf?n=' + reportNum);
      assert.ok([404, 409].includes(review.status), 'Changed PDF must never be served');
      assert.match(await review.text(), /unavailable|changed|review/i);
      const page = await (await fetch(base + '/approvals')).text();
      assert.match(page, /Evidence requires review/);
      assert.doesNotMatch(page, /Inspect verified PDF/);
      assert.deepEqual(fs.readFileSync(local('data/applications.md')), tracker);
      noSubmission();
    } finally { fs.writeFileSync(pdfFile, pdfBytes); }
    assert.equal((await fetch(base + '/api/review-pdf?n=' + reportNum)).status, 200,
      'Restoring the exact verified bytes should restore read-only review');
  });

  // Last on purpose: every check above requires that nothing was recorded.
  await t.test('the user can record an application they sent themselves, dated and labelled as their own report', async () => {
    const post = body => fetch(base + '/api/status', { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ n: applicationNum, status: 'Applied', ...body }) });
    const before = fs.readFileSync(local('data/applications.md'));
    for (const applied of [true, {}, { on: '2026-11-20' }, { on: '2999-01-01', proof: 'page' }, { on: '2026-11-31', proof: 'page' }]) {
      const refused = await post({ applied });
      assert.equal(refused.status, 400, await refused.text());
    }
    assert.equal((await post({})).status, 409, 'the bare shortcut stays refused');
    assert.deepEqual(fs.readFileSync(local('data/applications.md')), before);

    const saved = await post({ applied: { on: '2026-11-20', proof: 'page' } });
    assert.equal(saved.status, 200, await saved.clone().text());
    assert.equal((await saved.json()).status, 'Applied');
    const row = () => fs.readFileSync(local('data/applications.md'), 'utf8').split('\n').find(line => line.includes(metadata.company));
    assert.match(row(), /\| Applied \|.*Applied 2026-11-20 \(self-reported: confirmation page seen\)/);
    assert.match(fs.readFileSync(local('data/status-log.tsv'), 'utf8'), /\t2026-11-20\tEvaluated\tApplied\tweb\t/);
    assert.match(fs.readFileSync(local('data/follow-ups.md'), 'utf8'), new RegExp('next #' + applicationNum + ' 2026-11-27'));
    const due = (await (await fetch(base + '/api/followups')).json()).entries.find(entry => String(entry.num) === String(applicationNum));
    assert.equal(due.appliedDate, '2026-11-20');

    const corrected = await post({ applied: { on: '2026-11-18', proof: 'email' } });
    assert.equal(corrected.status, 200, await corrected.clone().text());
    assert.match(row(), /Applied 2026-11-18 \(self-reported: confirmation email received\)/);
    assert.doesNotMatch(row(), /2026-11-20/, 'a correction replaces the earlier report');
  });

  await t.test('the user can record an application for a job that was never scored', async () => {
    const url = 'https://jobs.example.org/unscored-1';
    fs.writeFileSync(local('data/pipeline.md'), '# Pipeline\n\n## Pending\n\n- [ ] ' + url + ' | Unscored Co | Data Engineer\n');
    const post = body => fetch(base + '/api/applied', { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const job = { company: 'Unscored Co', role: 'Data Engineer', url };
    const applied = { on: '2026-11-20', proof: 'page' };
    const before = fs.readFileSync(local('data/applications.md'), 'utf8');
    for (const body of [{}, { job }, { job, applied: { on: '2999-01-01', proof: 'page' } }, { job: { ...job, company: '' }, applied }]) {
      assert.equal((await post(body)).status, 400);
    }
    assert.equal(fs.readFileSync(local('data/applications.md'), 'utf8'), before, 'a refused request adds no row');

    const saved = await post({ job, applied });
    assert.equal(saved.status, 200, await saved.clone().text());
    const { n, inboxCleared, linkSaved } = await saved.json();
    assert.deepEqual([inboxCleared, linkSaved], [true, true]);
    const tracker = fs.readFileSync(local('data/applications.md'), 'utf8');
    const rows = tracker.split('\n').filter(line => line.includes('Unscored Co'));
    assert.equal(rows.length, 1);
    assert.match(rows[0], /\| Applied \|.*Applied 2026-11-20 \(self-reported: confirmation page seen\)/);
    assert.match(rows[0], /\| N\/A \|/, 'no score is invented');
    assert.ok(rows[0].includes(url), 'the link is kept whatever columns the tracker has');
    assert.match(fs.readFileSync(local('data/follow-ups.md'), 'utf8'), new RegExp('next #' + n + ' 2026-11-27'));
    assert.match(fs.readFileSync(local('data/pipeline.md'), 'utf8'), /- \[x\] https:\/\/jobs\.example\.org\/unscored-1/);

    const again = await post({ job, applied });
    assert.equal(again.status, 409);
    assert.deepEqual((await again.json()).existing, { n, company: 'Unscored Co', role: 'Data Engineer', status: 'Applied' });
    assert.equal(fs.readFileSync(local('data/applications.md'), 'utf8'), tracker);
  });
});
