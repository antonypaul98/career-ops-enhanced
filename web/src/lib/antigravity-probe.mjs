import { spawnSync } from "node:child_process";
import { ANTIGRAVITY_VERSION, ANTIGRAVITY_REQUIRED_FLAGS, ANTIGRAVITY_MODEL } from "./antigravity-fencing.mjs";

// No prompt is executed. A different binary version must be reviewed before use.
export function verifyAntigravityBinary(bin, { cwd, env } = {}, run = spawnSync) {
  const options = { cwd, env, encoding: "utf8", timeout: 5_000, maxBuffer: 128_000, windowsHide: true };
  const version = run(bin, ["--version"], options);
  const help = run(bin, ["--help"], options);
  const models = run(bin, ["models"], options);
  const modelAvailable = String(models.stdout || "").split(/\r?\n/).some(line => line.split("\t")[1] === ANTIGRAVITY_MODEL);
  const text = `${help.stdout || ""}\n${help.stderr || ""}`;
  if (version.error || version.status !== 0 || String(version.stdout).trim() !== ANTIGRAVITY_VERSION
      || models.error || models.status !== 0 || !modelAvailable
      || help.error || help.status !== 0
      || ANTIGRAVITY_REQUIRED_FLAGS.some(flag => !new RegExp(`^\\s*${flag}\\s{2,}`, "m").test(text))) {
    throw new Error(`Antigravity ${ANTIGRAVITY_VERSION} with verified headless permission flags and the native quota model is required. No model was started.`);
  }
}
