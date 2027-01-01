// The version label must name the build being served, not the checkout, which
// moves ahead of it after an update without a rebuild.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WEB = fileURLToPath(new URL("../../", import.meta.url));

// The config captures the build's values; the route gets them inlined by the
// compiler, so setting them here stands in for `next build`.
async function builtFrom(web) {
  const { default: config } = await import(`${pathToFileURL(path.join(web, "next.config.mjs")).href}?t=${Math.random()}`);
  return config.env;
}

test("a later commit or version in the checkout does not change what the build reports", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "build-version-"));
  const web = path.join(root, "web");
  const cwd = process.cwd();
  const saved = { ...process.env };
  t.after(() => {
    process.chdir(cwd);
    for (const key of ["CAREER_OPS_BUILD_SHA", "CAREER_OPS_BUILD_VERSION"]) {
      if (key in saved) process.env[key] = saved[key]; else delete process.env[key];
    }
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync(web);
  cpSync(path.join(WEB, "next.config.mjs"), path.join(web, "next.config.mjs"));
  const release = (version) => {
    writeFileSync(path.join(web, "package.json"), JSON.stringify({ version }));
    const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" }).trim();
    git("init", "-q"); git("add", "-A"); git("commit", "-qm", version);
    return git("rev-parse", "--short", "HEAD");
  };

  const builtSha = release("0.1.0");
  Object.assign(process.env, await builtFrom(web));
  const laterSha = release("0.2.0");
  assert.notEqual(laterSha, builtSha);

  process.chdir(web);
  const { GET } = await import("../../src/app/api/version/route.ts");
  const body = await (await GET()).json();
  assert.deepEqual([body.sha, body.version, body.channel], [builtSha, "web 0.1.0", "alpha"]);

  // A rebuild does move it.
  assert.deepEqual(await builtFrom(web), { CAREER_OPS_BUILD_SHA: laterSha, CAREER_OPS_BUILD_VERSION: "0.2.0" });
});

test("the real config still builds without git", () => {
  const source = readFileSync(path.join(WEB, "next.config.mjs"), "utf8");
  const root = mkdtempSync(path.join(tmpdir(), "build-version-nogit-"));
  try {
    writeFileSync(path.join(root, "next.config.mjs"), source);
    writeFileSync(path.join(root, "package.json"), '{"version":"0.1.0"}');
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", `import c from ${JSON.stringify(pathToFileURL(path.join(root, "next.config.mjs")).href)}; console.log(JSON.stringify(c.env))`],
      { encoding: "utf8", env: { ...process.env, GIT_DIR: path.join(root, "absent") } });
    assert.deepEqual(JSON.parse(out), { CAREER_OPS_BUILD_SHA: "", CAREER_OPS_BUILD_VERSION: "0.1.0" });
  } finally { rmSync(root, { recursive: true, force: true }); }
});
