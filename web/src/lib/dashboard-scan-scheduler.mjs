// Runs due saved scans while the dashboard is up, on platforms without the
// Windows Task Scheduler integration. It only decides WHEN to start the existing
// scheduled-jobs-runner.mjs, which owns the locks, queue, retries and history;
// that runner is zero-token and never evaluates roles or applies.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readScheduledStore } from "./scheduled-jobs-store.mjs";

export const CHECK_INTERVAL_MS = 60_000;
export const FAILURE_BACKOFF_MS = 15 * 60_000;
// Bundled server entries do not share module state, so the instance is global.
const KEY = Symbol.for("career-ops.dashboard-scan-scheduler");

export function dashboardSchedulerEnabled({ platform = process.platform, env = process.env } = {}) {
  if (platform === "win32" || env.NODE_ENV !== "production") return false;
  return !["off", "0", "false"].includes(String(env.CAREER_OPS_SCAN_SCHEDULER ?? "").trim().toLowerCase());
}

/** True when an active scan is due, or one was queued and never finished. */
export function hasDueWork(store, nowMs = Date.now()) {
  const active = (store?.jobs ?? []).filter((job) => job.status === "active");
  return active.some((job) => Date.parse(job.nextRunAt || job.startAt) <= nowMs)
    || (store?.queue ?? []).some((item) => active.some((job) => job.id === item.jobId));
}

export function createDashboardScheduler({
  storePath, runner, cwd, spawnFn = spawn, now = Date.now, readStore = readScheduledStore, exists = existsSync,
}) {
  const state = { lastCheckAt: null, lastError: null, busy: false };
  let retryAfter = 0;
  let timer = null;

  function finish(error) {
    if (!state.busy) return;
    state.busy = false;
    state.lastError = error;
    retryAfter = error ? now() + FAILURE_BACKOFF_MS : 0;
  }

  function check() {
    const at = now();
    state.lastCheckAt = new Date(at).toISOString();
    if (state.busy || at < retryAfter || !exists(storePath)) return false;
    try {
      if (!hasDueWork(readStore(storePath), at)) return false;
      state.busy = true;
      const child = spawnFn(process.execPath, [runner], { cwd, stdio: "ignore", windowsHide: true });
      child.once("error", () => finish("Could not start the scan runner."));
      child.once("exit", (code) => finish(code === 0 ? null : "The last automatic scan did not finish. See Run Logs."));
      child.unref?.();
      return true;
    } catch {
      state.busy = true;
      finish("Saved scans could not be read.");
      return false;
    }
  }

  return {
    check,
    start() {
      if (timer) return;
      timer = setInterval(check, CHECK_INTERVAL_MS);
      timer.unref?.();
    },
    stop() { clearInterval(timer); timer = null; },
    status: () => ({ enabled: timer !== null, lastCheckAt: state.lastCheckAt, lastError: state.lastError }),
  };
}

export function startDashboardScheduler(options) {
  if (!dashboardSchedulerEnabled() || globalThis[KEY]) return;
  globalThis[KEY] = createDashboardScheduler(options);
  globalThis[KEY].start();
}

export function dashboardSchedulerStatus() {
  return globalThis[KEY]?.status() ?? { enabled: false, lastCheckAt: null, lastError: null };
}
