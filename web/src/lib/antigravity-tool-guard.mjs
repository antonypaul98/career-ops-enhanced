import fs from "node:fs";
import path from "node:path";

// read_url(*) does not block search_web in native 1.5.24. The worker needs
// no tools: all posting and candidate context is supplied by the backend.
// Use the documented PreToolUse gate for every tool, including future names,
// while retaining permission-category denials as a second layer.
// https://antigravity.google/docs/hooks?tab=cli#pretooluse
export function antigravityToolHooks({ execPath = process.execPath, platform = process.platform } = {}) {
  const quote = value => {
    if (platform === "win32") {
      if (/["%!\r\n]/.test(value)) throw new Error("Unsafe Antigravity guard executable path.");
      return `"${value}"`;
    }
    return "'" + value.replaceAll("'", "'\\''") + "'";
  };
  const code = "process.stdin.resume();process.stdout.write(JSON.stringify({decision:'deny',reason:'CAREER_OPS_TOOL_DENIED'}))";
  return { "career-ops-no-tools": { PreToolUse: [{ matcher: "*", hooks: [{
    type: "command", command: `${quote(execPath)} -e ${quote(code)}`, timeout: 10,
  }] }] } };
}

export function installAntigravityToolGuard(cwd) {
  const directory = path.join(cwd, ".agents");
  const file = path.join(directory, "hooks.json");
  const body = JSON.stringify(antigravityToolHooks()) + "\n";
  fs.mkdirSync(directory, { mode: 0o700 });
  fs.writeFileSync(file, body, { flag: "wx", mode: 0o600 });
  return () => {
    let intact = false;
    try {
      intact = fs.lstatSync(directory).isDirectory() && fs.lstatSync(file).isFile() && fs.readFileSync(file, "utf8") === body;
    } catch { /* A missing or unreadable guard must not start inference. */ }
    if (!intact) throw new Error("Antigravity tool guard changed. No model was started.");
  };
}

