#!/usr/bin/env node
// server.mjs — starts the dashboard on the interface bind-host.mjs chooses.
//
// A thin shell on purpose: every decision lives in src/lib/bind-host.mjs, which
// is pure and unit-tested, so this file only resolves next, reports what is
// about to be exposed, and forwards the child's exit status. See that module and
// origin-guard.mjs's header for why the bind is the access control.
//
// Imports nothing outside web/: this tree is excluded from the core's packaging
// and coverage contracts (validate-system-paths-coverage.mjs EXCLUDE_PREFIXES),
// so lib/cli-flags.mjs and lib/is-main-module.mjs are out of reach by design.

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import os from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { planNextRun } from "./src/lib/bind-host.mjs";
import { explainFailedStart } from "./src/lib/port-in-use.mjs";

const requireHere = createRequire(import.meta.url);
const [command, ...extra] = process.argv.slice(2);

const plan = planNextRun({
  command,
  extra,
  envValue: process.env.CAREER_OPS_WEB_ALLOWED_HOSTS,
});
if (!plan.ok) {
  console.error(plan.error);
  process.exit(1);
}

// Reported before next is resolved: a user whose install is broken should still
// learn their run would have been network-reachable, and the required CI job has
// no web/node_modules, so anything below the resolve is untestable there.
if (plan.hostFlagSupplied) {
  // No bind was injected, so next resolves the flag itself and this process does
  // not know the answer. Saying "may be" is the whole point: the alternative is
  // reimplementing commander here and asserting a bind that could be wrong, which
  // is how this launcher once announced loopback while every interface was open.
  console.error(
    "career-ops web: -H/--hostname supplied, so next chooses the bind — this run may be " +
      "reachable from your network.",
  );
  if (plan.grantsNoNewHost) {
    // The one combination with no honest reading: an open port whose Host filter
    // names nobody it could not already serve on loopback. It refuses LAN clients
    // that identify themselves truthfully and admits any that spell
    // `Host: localhost`. A list of only loopback spellings counts as naming
    // nobody, which is why this asks what the list grants rather than its length.
    console.error(
      "career-ops web: CAREER_OPS_WEB_ALLOWED_HOSTS names no host beyond loopback, so if that " +
        "flag opens the socket the request guard will refuse honest clients on this interface " +
        "and admit spoofed loopback ones. Name the hosts that should reach it in that variable.",
    );
  }
} else if (plan.widened) {
  console.error(
    `career-ops web: binding ${plan.bindHost} — reachable from your network ` +
      `(allowed hosts: ${plan.allowedHosts.join(", ")}).`,
  );
  if (plan.loopbackUnreachable) {
    console.error(
      `career-ops web: one socket carries one address, so http://localhost:PORT will not answer — ` +
        `open it at ${plan.bindHost}. Name a loopback host alongside it to bind every interface instead.`,
    );
  }
} else {
  console.error(`career-ops web: binding ${plan.bindHost} — loopback only.`);
}

// next's declared entry, not the private dist path: node_modules/.bin/next is a
// .cmd on Windows that spawn() cannot exec without a shell, and a shell would
// reparse every forwarded argument.
let nextEntry;
try {
  const manifest = requireHere.resolve("next/package.json");
  nextEntry = join(dirname(manifest), requireHere(manifest).bin.next);
} catch (err) {
  console.error(
    err.code === "MODULE_NOT_FOUND"
      ? "Cannot find next — run `npm ci` in web/ and retry."
      : `Cannot resolve next (${err.code ?? "error"}): ${err.message}`,
  );
  process.exit(1);
}

// cwd is pinned to this file's directory rather than inherited: career-ops.ts
// resolves the checkout as `resolve(process.cwd(), "..")`, so a run started from
// the repo root would otherwise read the repo's PARENT as the career-ops root.
//
// Asynchronous so this process can hear a stop request. Blocked in spawnSync it
// died on the signal alone, leaving next running with the port: the next start
// then failed, or the browser kept showing the version from before an update.
const child = spawn(process.execPath, [nextEntry, ...plan.argv], {
  cwd: dirname(fileURLToPath(import.meta.url)),
  stdio: "inherit",
});

// next finishes open requests before it exits, and a scan can hold one for many
// minutes. This stays under the 20 s launchd allows before it kills the job.
const STOP_GRACE_MS = 10_000;
let stopSignal = null;
// Ctrl-C reaches next from the terminal as well; it ignores the second copy.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    child.kill(signal);
    if (stopSignal) return;
    stopSignal = signal;
    setTimeout(() => child.kill("SIGKILL"), STOP_GRACE_MS).unref();
  });
}

child.once("error", (error) => {
  console.error(`Could not start next: ${error.message}`);
  process.exit(1);
});
// A signalled child reports a null code. Exiting 128+signal keeps a SIGTERM
// distinguishable from a startup failure. When the grace ran out, the signal
// that was asked for is reported, not the SIGKILL that enforced it.
child.once("exit", async (code, signal) => {
  // next reports every failed start as 1; only a taken port is explained here.
  if (code === 1 && !stopSignal) {
    const why = await explainFailedStart({
      command, extra, envPort: process.env.PORT, host: plan.bindHost, platform: process.platform,
    });
    if (why) console.error(why);
  }
  const reported = signal && (stopSignal ?? signal);
  process.exit(reported ? 128 + (os.constants.signals[reported] ?? 0) : code ?? 1);
});
