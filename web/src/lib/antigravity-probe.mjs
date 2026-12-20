import { spawn } from "node:child_process";
import { createProcessTreeStopper } from "./process-tree.mjs";
import { ANTIGRAVITY_VERSIONS, ANTIGRAVITY_REQUIRED_FLAGS, ANTIGRAVITY_MODEL } from "./antigravity-fencing.mjs";

const TIMEOUT_MS = 5_000;
const OUTPUT_BYTES = 128_000;
const CONTRACT_ERROR = `Antigravity ${ANTIGRAVITY_VERSIONS.join(" or ")} with verified headless permission flags and the native quota model is required. No model was started.`;

function failure(message, name = "Error") {
  return Object.assign(new Error(message + " No model was started."), { name });
}

function bounded(value, ceiling) {
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, ceiling) : ceiling;
}

/**
 * Verify metadata without blocking cancellation or starting a model. One deadline
 * and one stdout+stderr byte budget cover ALL probes, not each command separately.
 * Abort, timeout and output overflow await bounded process-tree cleanup (250 ms
 * POSIX escalation; at most 1 s for Windows taskkill) before rejecting.
 * Child output and launch errors never become public error messages.
 *
 * @param {string} bin
 * @param {{cwd?: string, env?: NodeJS.ProcessEnv, signal?: AbortSignal, timeoutMs?: number, maxOutputBytes?: number}} [options]
 * @param {{spawnFn?: typeof spawn, createStopper?: typeof createProcessTreeStopper}} [dependencies]
 */
export async function verifyAntigravityBinary(bin, options = {}, dependencies = {}) {
  const { cwd, env, signal } = options;
  const spawnFn = dependencies.spawnFn ?? spawn;
  const makeStopper = dependencies.createStopper ?? createProcessTreeStopper;
  const timeoutMs = bounded(options.timeoutMs, TIMEOUT_MS);
  const outputLimit = bounded(options.maxOutputBytes, OUTPUT_BYTES);
  const abort = new AbortController();
  const cancel = () => abort.abort(failure("Antigravity startup verification was cancelled.", "AbortError"));
  const checkAbort = () => { if (abort.signal.aborted) throw abort.signal.reason; };
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  const deadline = setTimeout(() => abort.abort(failure("Antigravity startup verification timed out.", "TimeoutError")), timeoutMs);
  let outputBytes = 0;

  const probe = (args) => new Promise((resolve, reject) => {
    try { checkAbort(); } catch (error) { reject(error); return; }
    let child;
    try {
      child = spawnFn(bin, args, { cwd, env, windowsHide: true,
        detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
    } catch {
      reject(failure("Antigravity startup verification could not launch."));
      return;
    }
    const stopper = makeStopper(child, { graceMs: 250, waitTimeoutMs: 1_000 });
    let ending = false;
    let stdout = "";
    let stderr = "";
    const finish = async (error) => {
      if (ending) return;
      ending = true;
      abort.signal.removeEventListener("abort", onAbort);
      if (error && child.pid) {
        stopper.stop();
        try { await stopper.waitForStop(); }
        catch { error = failure("Antigravity startup verification stopped, but process cleanup could not be confirmed."); }
      } else stopper.settled();
      if (error) reject(error); else resolve({ stdout, stderr });
    };
    const onAbort = () => { void finish(abort.signal.reason); };
    const collect = (destination, chunk) => {
      if (ending) return;
      outputBytes += Buffer.byteLength(chunk);
      if (outputBytes > outputLimit) {
        void finish(failure("Antigravity startup verification exceeded its output limit."));
        return;
      }
      if (destination === "stdout") stdout += chunk;
      else stderr += chunk;
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => collect("stdout", chunk));
    child.stderr.on("data", chunk => collect("stderr", chunk));
    child.on("error", () => { void finish(failure("Antigravity startup verification could not complete.")); });
    child.once("close", code => {
      stopper.settled();
      void finish(code === 0 ? undefined : failure("Antigravity startup verification failed."));
    });
    abort.signal.addEventListener("abort", onAbort, { once: true });
    // Covers cancellation during a synchronous spawn mock as well as already
    // cancelled requests; no subsequent metadata command can start afterward.
    if (abort.signal.aborted) onAbort();
  });

  try {
    const version = await probe(["--version"]);
    checkAbort();
    if (!ANTIGRAVITY_VERSIONS.includes(version.stdout.trim())) throw new Error(CONTRACT_ERROR);
    const help = await probe(["--help"]);
    checkAbort();
    const text = `${help.stdout}\n${help.stderr}`;
    if (ANTIGRAVITY_REQUIRED_FLAGS.some(flag => !new RegExp(`^\\s*${flag}\\s{2,}`, "m").test(text))) throw new Error(CONTRACT_ERROR);
    const models = await probe(["models"]);
    checkAbort();
    const entries = models.stdout.split(/\r?\n/).map(line => line.split("\t"))
      .filter(fields => fields[0] === ANTIGRAVITY_MODEL);
    if (entries.length !== 1 || entries[0].length !== 2 || !entries[0][1].trim()) throw new Error(CONTRACT_ERROR);
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener("abort", cancel);
  }
}
