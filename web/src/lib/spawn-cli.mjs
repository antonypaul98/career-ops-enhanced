import { spawn } from "node:child_process";
import { prepareOpenCodeReadOnlyLaunch } from "./opencode-readonly.mjs";
import { fenceArgs } from "./cli-fencing.mjs";
import { prepareCliLaunch } from "./cli-launch.mjs";
import { verifyAntigravityBinary } from "./antigravity-probe.mjs";
import { installAntigravityToolGuard } from "./antigravity-tool-guard.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createProcessTreeStopper } from "./process-tree.mjs";

const antigravityPrepared = Symbol("backend-context-only");
export function antigravityEnvironment(env = {}) {
  // Preserve native OAuth/config discovery and executable/TLS basics, not API
  // keys, arbitrary NODE_OPTIONS preloads, project paths or unrelated secrets.
  const names = new Set(["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PATH", "Path",
    "SystemRoot", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "TMPDIR",
    "LANG", "LC_ALL", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS"]);
  return Object.fromEntries(Object.entries(env).filter(([key]) => names.has(key)));
}

/** Only the structured /api/run flow supplies a complete backend-owned prompt.
 * Other routes must not silently run a tool-starved or unvalidated AGY result. */
export async function spawnAntigravityWorker(binPath, args, options) {
  if (args.length !== 4 || args[0] !== "-p" || typeof args[1] !== "string" || !args[1].trim() || args[2] !== "--output-format" || args[3] !== "stream-json")
    throw new Error("Antigravity requires the validated structured evaluation/PDF route.");
  if (Buffer.byteLength(args[1] || '', "utf8") > 500_000)
    throw new Error("Antigravity context exceeds the safe invocation limit. No model was started.");
  const env = antigravityEnvironment(options.env);
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "career-ops-agy-"));
  const cleanup = () => fs.rmSync(cwd, { recursive: true, force: true });
  try {
    const verifyToolGuard = installAntigravityToolGuard(cwd);
    const launch = prepareCliLaunch(binPath, []);
    await verifyAntigravityBinary(launch.command, { ...options, cwd, env });
    options.signal?.throwIfAborted();
    options.beforeSpawn?.();
    options.signal?.throwIfAborted();
    verifyToolGuard();
    const { signal, beforeSpawn, ...spawnOptions } = options;
    // One documented stdin user event followed by EOF: no argv size limit,
    // process-list candidate disclosure, prompt files or additional turns.
    const child = spawnHeadlessCli(binPath, ["--input-format", "stream-json", "--output-format", "stream-json"], { ...spawnOptions, cwd, env }, {
      cliId: "antigravity", capabilities: { writes: false, network: false },
      [antigravityPrepared]: true,
      stdin: JSON.stringify({ event: "user", message: { content: args[1] } }) + "\n",
    });
    const stopper = createProcessTreeStopper(child);
    const abort = () => stopper.stop();
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    const settled = () => { signal?.removeEventListener("abort", abort); stopper.settled(); cleanup(); };
    child.once("close", settled);
    child.once("error", settled);
    return child;
  } catch (error) { cleanup(); throw error; }
}

// Plain .mjs (same pattern as tracker-table.mjs/clean-chips.mjs) so
// tests/lib/spawn-cli.test.mjs can import it directly under Node. Import it with the
// .mjs extension included (e.g. "@/lib/spawn-cli.mjs") — unlike .ts files,
// which TypeScript resolves without an extension, ESM specifiers for plain
// JS modules must be fully specified.

/**
 * Spawn a headless agent CLI with stdin closed, under the worker's permissions.
 *
 * CLIs such as `codex exec` read additional prompt text from stdin when a pipe
 * is left open. A web request never supplies that extra input, so leaving the
 * default pipe open makes Codex wait forever without producing stdout. This is
 * the ONLY spawn path for CLI-invoking routes — every call site should use it
 * instead of `node:child_process`'s `spawn` directly, so the fix can't drift.
 *
 * It also replaces the `stdio: ["ignore", ...]` the apply planners used to spell
 * for the same reason — one mechanism means one place for this to be right.
 * The options type omits `stdio` on purpose: stdout/stderr must stay pipes for
 * every caller's stream handlers, and TypeScript keeps `child.stdout` non-null
 * only under that contract. `stdin` is still optional-chained so an untyped
 * caller passing `stdio` anyway degrades safely (null stdin) instead of throwing.
 *
 * `fencing` is REQUIRED, and that is the point (#2507). Permission used to be
 * applied per route, so it reached only the one route that remembered — every
 * other CLI ran unrestricted. Demanding it here means a new route cannot spawn an
 * unfenced agent by omission: it does not compile. Declare what the worker needs
 * (worker-capabilities.mjs) and this translates it for whichever runtime the user
 * picked (cli-fencing.mjs); a runtime with no verified mechanism is passed
 * through untouched, and fencingReport() grades the run so the UI can say so
 * rather than pretending.
 *
 * The one thing that legitimately spawns a CLI without coming through here is
 * cli-fencing-probe.mjs, which runs `--help` to ask whether the binary supports
 * the flags it would be fenced with. That executes no prompt, no model and no
 * tools, so there is nothing to fence — and it cannot import this module anyway
 * without making the two a cycle.
 *
 * @param {string} binPath
 * @param {string[]} args
 * @param {import("node:child_process").SpawnOptionsWithoutStdio} options
 * @param {{cliId: string, capabilities: import("./worker-capabilities.mjs").Capabilities, stdin?: string}} fencing
 */
export function spawnHeadlessCli(binPath, args, options, fencing) {
  // Fail fast rather than spawn unfenced. Omitting `fencing` used to spread
  // `undefined` into nothing, leaving cliId undefined — which matches no fencer,
  // so the raw argv was spawned with no error at all. The docstring's "it does
  // not compile" holds only for the .ts call sites: `checkJs` is off, so a .mjs
  // caller gets no signal from tsc. A silently unrestricted agent is precisely
  // the outcome this parameter exists to prevent, so refuse to start.
  if (!fencing?.cliId || !fencing?.capabilities) {
    throw new Error(
      `spawnHeadlessCli: refusing to spawn ${binPath} without {cliId, capabilities}. ` +
        "Declare what the worker needs (worker-capabilities.mjs) so its permissions can be applied.",
    );
  }
  if (fencing.capabilities.tools === false) {
    const expected = ["run", "--format", "json", "--model", "opencode/glm-5.3-flash-free", "--title", "Career Ops evaluation-only"];
    if (fencing.cliId !== "opencode" || JSON.stringify(args) !== JSON.stringify(expected)
        || typeof fencing.stdin !== "string" || !fencing.stdin.length || fencing.stdin.length > 500_000)
      throw new Error("Tool-free preview requires the fixed free-model invocation and an in-memory prompt.");
  }
  const { args: fencedArgs } = fenceArgs({ ...fencing, args });
  // On Windows an npm-installed CLI is a script shim spawn() cannot run without a
  // shell, so launch the .js/.exe it wraps (a no-op elsewhere; cli-launch.mjs).
  // After fencing, so the fencers see the CLI's own argv rather than node's.
  const launch = prepareCliLaunch(binPath, fencedArgs);
  if (fencing.cliId === "antigravity" && !fencing[antigravityPrepared])
    throw new Error("Antigravity requires asynchronous preflight and backend-supplied context via the evaluation/PDF route.");
  const openCode = fencing.cliId === "opencode"
    ? prepareOpenCodeReadOnlyLaunch(launch.command, { cwd: options.cwd, env: options.env, capabilities: fencing.capabilities, streaming: launch.args.includes("--format") && launch.args.includes("json") })
    : null;
  const child = spawn(launch.command, launch.args, {
    ...options,
    ...(openCode?.cwd ? { cwd: openCode.cwd } : {}),
    env: openCode?.env ?? options.env,
    // A dedicated process group lets cancellation stop grandchildren as well.
    detached: options.detached ?? process.platform !== "win32",
  });
  child.once("close", () => openCode?.cleanup());
  child.once("error", () => openCode?.cleanup());
  child.stdin?.on("error", () => {}); // The provider can exit before consuming stdin.
  child.stdin?.end(fencing.stdin);
  return child;
}
