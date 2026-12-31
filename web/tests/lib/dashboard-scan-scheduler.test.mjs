import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { FAILURE_BACKOFF_MS, createDashboardScheduler, dashboardSchedulerEnabled, hasDueWork } from "../../src/lib/dashboard-scan-scheduler.mjs";

const NOW = Date.parse("2026-12-31T23:00:00Z");
const job = (over = {}) => ({ id: "a", status: "active", startAt: "2026-10-26T02:45:53Z", nextRunAt: "2026-10-26T02:45:53Z", ...over });
const store = (jobs, queue = []) => ({ jobs, queue, runs: [] });

test("runs only in a production dashboard without an OS scheduler, unless switched off", () => {
  const on = { NODE_ENV: "production" };
  assert.equal(dashboardSchedulerEnabled({ platform: "darwin", env: on }), true);
  assert.equal(dashboardSchedulerEnabled({ platform: "linux", env: on }), true);
  assert.equal(dashboardSchedulerEnabled({ platform: "win32", env: on }), false);
  assert.equal(dashboardSchedulerEnabled({ platform: "darwin", env: { NODE_ENV: "development" } }), false);
  for (const value of ["off", " OFF ", "0", "false"]) {
    assert.equal(dashboardSchedulerEnabled({ platform: "darwin", env: { ...on, CAREER_OPS_SCAN_SCHEDULER: value } }), false);
  }
});

test("due work is an overdue active scan or an unfinished queue entry", () => {
  assert.equal(hasDueWork(store([job()]), NOW), true);
  assert.equal(hasDueWork(store([job({ nextRunAt: "2027-01-01T02:00:00Z" })]), NOW), false);
  assert.equal(hasDueWork(store([job({ status: "paused" })]), NOW), false);
  assert.equal(hasDueWork(store([job({ nextRunAt: "2027-01-01T02:00:00Z" })], [{ jobId: "a" }]), NOW), true);
  assert.equal(hasDueWork(store([job({ status: "paused" })], [{ jobId: "a" }]), NOW), false);
  assert.equal(hasDueWork(store([]), NOW), false);
});

function harness(over = {}) {
  const children = [];
  let clock = NOW;
  const scheduler = createDashboardScheduler({
    storePath: "/synthetic/scheduled-jobs.json", runner: "/synthetic/runner.mjs", cwd: "/synthetic",
    now: () => clock, exists: () => true, readStore: () => store([job()]),
    spawnFn: (bin, args, options) => { const child = Object.assign(new EventEmitter(), { args, options }); children.push(child); return child; },
    ...over,
  });
  return { scheduler, children, advance: (ms) => { clock += ms; } };
}

test("one runner at a time, started again only after it exits", () => {
  const { scheduler, children } = harness();
  assert.equal(scheduler.check(), true);
  assert.equal(scheduler.check(), false);
  assert.deepEqual(children[0].args, ["/synthetic/runner.mjs"]);
  assert.equal(children[0].options.shell, undefined);
  children[0].emit("exit", 0);
  assert.equal(scheduler.status().lastError, null);
  assert.equal(scheduler.check(), true);
  assert.equal(children.length, 2);
});

test("a failed or unstartable runner is reported and backs off", () => {
  for (const fail of [(c) => c.emit("exit", 1), (c) => c.emit("exit", null, "SIGKILL"), (c) => c.emit("error", new Error("/private/path"))]) {
    const { scheduler, children, advance } = harness();
    scheduler.check();
    fail(children[0]);
    assert.ok(scheduler.status().lastError);
    assert.doesNotMatch(scheduler.status().lastError, /private/);
    assert.equal(scheduler.check(), false);
    advance(FAILURE_BACKOFF_MS);
    assert.equal(scheduler.check(), true);
  }
});

test("no saved scans or an unreadable store never starts a runner or throws", () => {
  const absent = harness({ exists: () => false });
  assert.equal(absent.scheduler.check(), false);
  assert.equal(absent.scheduler.status().lastError, null);
  const corrupt = harness({ readStore: () => { throw new Error("bad json"); } });
  assert.equal(corrupt.scheduler.check(), false);
  assert.equal(corrupt.scheduler.status().lastError, "Saved scans could not be read.");
  assert.equal(absent.children.length + corrupt.children.length, 0);
});
