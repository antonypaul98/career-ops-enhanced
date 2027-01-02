// The dashboard can remove the example person from a profile: only the entries the
// user chose, never one of their own, with the earlier file kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { register } from "node:module";
import * as yaml from "js-yaml";

const webSrc = fileURLToPath(new URL("../../src/", import.meta.url));
const loader = `
  import { existsSync } from "node:fs";
  import path from "node:path";
  import { pathToFileURL } from "node:url";
  export async function resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const base = path.join(${JSON.stringify(webSrc)}, specifier.slice(2));
      for (const ext of [".ts", ".tsx", ".mjs", ".js", ""]) {
        if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  }
`;
register(`data:text/javascript,${encodeURIComponent(loader)}`, pathToFileURL(webSrc));
const { GET, POST } = await import("../../src/app/api/profile/example/route.ts");

const code = fileURLToPath(new URL("../../../", import.meta.url));
const example = yaml.load(readFileSync(path.join(code, "config", "profile.example.yml"), "utf8"));

async function withProfile(text, fn) {
  const root = mkdtempSync(path.join(tmpdir(), "career-ops-example-profile-"));
  const config = path.join(root, "config");
  mkdirSync(config);
  const file = path.join(config, "profile.yml");
  if (text !== undefined) writeFileSync(file, text);
  const before = { root: process.env.CAREER_OPS_ROOT, code: process.env.CAREER_OPS_CODE_ROOT };
  process.env.CAREER_OPS_ROOT = root;
  process.env.CAREER_OPS_CODE_ROOT = code;
  try {
    await fn({ config, file });
  } finally {
    for (const [name, value] of [["CAREER_OPS_ROOT", before.root], ["CAREER_OPS_CODE_ROOT", before.code]]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(root, { recursive: true, force: true });
  }
}
const post = (body) => POST(new Request("http://fixture.invalid/api/profile/example", { method: "POST", body: JSON.stringify(body) }));
const list = async () => (await (await GET()).json()).leftovers;
const inherited = yaml.dump({ ...example, candidate: { ...example.candidate, full_name: "Test Person" } });

test("lists the example's values and removes only the chosen ones, with a backup", async () => {
  await withProfile(inherited, async ({ config, file }) => {
    const found = await list();
    const keep = found.find((item) => item.path === "location.country");
    const response = await post({ ids: found.filter((item) => item !== keep).map((item) => item.id) });
    assert.equal(response.status, 200);
    const body = await response.json();
    const saved = yaml.load(readFileSync(file, "utf8"));
    assert.equal(saved.candidate.full_name, "Test Person");
    assert.deepEqual(saved.location, { country: "United States" });
    assert.ok(!("narrative" in saved) && !("phone" in saved.candidate));
    assert.equal(readFileSync(path.join(config, body.backup), "utf8"), inherited);
    assert.deepEqual(await list(), []);
  });
});

test("an id that is not an example value changes nothing", async () => {
  await withProfile(inherited, async ({ config, file }) => {
    for (const [body, status] of [[{ ids: ['candidate.full_name="Test Person"'] }, 409], [{ ids: [] }, 400], [{ ids: [1] }, 400], [null, 400]]) {
      assert.equal((await post(body)).status, status);
    }
    assert.equal(readFileSync(file, "utf8"), inherited);
    assert.deepEqual(readdirSync(config), ["profile.yml"]);
  });
});

test("an absent or malformed profile lists nothing and is never written", async () => {
  for (const text of [undefined, "candidate: [broken\n", "- a list\n"]) {
    await withProfile(text, async ({ config }) => {
      const before = readdirSync(config);
      assert.deepEqual(await list(), []);
      assert.equal((await post({ ids: ["x"] })).status, 409);
      assert.deepEqual(readdirSync(config), before);
    });
  }
});
