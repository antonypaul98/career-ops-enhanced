// Your details on the Config page: what is shown is what the profile says, and a
// save changes only the fields the user edited.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { register } from "node:module";
import * as yaml from "js-yaml";
import { applyDetails, describedRoles, detailsError, readDetails } from "../../src/lib/profile-details.mjs";
import { profileRoleKeywords } from "../../src/lib/role-keywords.mjs";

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
const { GET, POST } = await import("../../src/app/api/profile/details/route.ts");

const SOURCE = `# a note the backup keeps
candidate:
  full_name: Synthetic Person
  email: person@example.invalid
  title: Data Engineer
target_roles:
  primary: [Data Engineer]
location:
  country: United States
  timezone: CST
`;
async function withProfile(source, fn) {
  const root = mkdtempSync(path.join(tmpdir(), "career-ops-details-"));
  const config = path.join(root, "config");
  mkdirSync(config);
  const file = path.join(config, "profile.yml");
  if (source !== undefined) writeFileSync(file, source);
  const before = process.env.CAREER_OPS_ROOT;
  process.env.CAREER_OPS_ROOT = root;
  try {
    await fn({ config, file, read: () => yaml.load(readFileSync(file, "utf8")) });
  } finally {
    if (before === undefined) delete process.env.CAREER_OPS_ROOT;
    else process.env.CAREER_OPS_ROOT = before;
    rmSync(root, { recursive: true, force: true });
  }
}
const post = (body) => POST(new Request("http://fixture.invalid/api/profile/details", { method: "POST", body: JSON.stringify(body) }));

test("saving changes only the edited fields and keeps the earlier file", async () => {
  await withProfile(SOURCE, async ({ config, file, read }) => {
    const shown = (await (await GET()).json()).details;
    assert.equal(shown.name, "Synthetic Person");
    assert.equal(shown.phone, "");
    assert.equal(shown.usWork, "");
    const response = await post({ phone: " +1 (555) 010-0199 ", linkedin: "linkedin.com/in/synthetic", email: "", usWork: "later" });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.details.usWork, "later");
    const expected = yaml.load(SOURCE);
    expected.candidate = { full_name: "Synthetic Person", title: "Data Engineer", phone: "+1 (555) 010-0199", linkedin: "linkedin.com/in/synthetic" };
    Object.assign(expected.location, { authorized_in: ["United States"], sponsorship_later_in: ["United States"], needs_sponsorship: true });
    assert.deepEqual(read(), expected);
    assert.equal(readFileSync(path.join(config, body.backup), "utf8"), SOURCE);
    assert.ok(readFileSync(file, "utf8").length);
  });
});

test("every answer about US work reads back as it was given, from any other answer", () => {
  for (const first of ["", "yes", "later", "no"]) {
    for (const then of ["", "yes", "later", "no"]) {
      const saved = applyDetails(applyDetails({}, { usWork: first }), { usWork: then });
      assert.equal(readDetails(saved).usWork, then, `${first} then ${then}`);
    }
  }
  assert.equal(applyDetails({}, { usWork: "yes" }).location.needs_sponsorship, false);
  assert.equal(readDetails({ location: { authorized_in: "USA" } }).usWork, "yes");
});

test("an answer about the US leaves other countries alone", () => {
  const before = { location: { authorized_in: ["Canada", "U.S."], needs_sponsorship: true } };
  assert.deepEqual(applyDetails(before, { usWork: "yes" }).location, { authorized_in: ["Canada", "United States"], needs_sponsorship: true });
  assert.deepEqual(applyDetails(before, { usWork: "" }).location, { authorized_in: ["Canada"], needs_sponsorship: true });
  assert.deepEqual(before.location.authorized_in, ["Canada", "U.S."]);
});

test("the older layout with top-level contact details is read and written in place", () => {
  const old = { name: "Synthetic Person", phone: "555 010 0100", location: "Austin, TX", linkedin: { url: "https://linkedin.com/in/old" } };
  assert.equal(readDetails(old).linkedin, "https://linkedin.com/in/old");
  assert.equal(applyDetails(old, { phone: "555 010 0199" }).phone, "555 010 0199");
  assert.equal(readDetails(applyDetails(old, { phone: "" })).phone, "");
  const moved = applyDetails(old, { usWork: "no" });
  assert.deepEqual(moved.candidate, { location: "Austin, TX" });
  assert.deepEqual(moved.location, { needs_sponsorship: true });
});

test("a detail that cannot be right is refused with a reason, and nothing is written", async () => {
  await withProfile(SOURCE, async ({ config, file }) => {
    for (const bad of [{}, [], null, { email: "nope" }, { phone: "call me" }, { linkedin: "javascript:alert(1)" }, { website: "my site" },
      { name: "a\nb" }, { name: 1 }, { usWork: "maybe" }, { constructor: "x" }, { spend_tier: "premium" }, { name: "x".repeat(201) }]) {
      const response = await post(bad);
      assert.equal(response.status, 400, JSON.stringify(bad));
      assert.ok((await response.json()).error);
    }
    assert.equal(readFileSync(file, "utf8"), SOURCE);
    assert.deepEqual(readdirSync(config), ["profile.yml"]);
  });
  for (const good of [{ website: "https://example.com/me" }, { github: "github.com/x" }, { phone: "555-010-0100 x12" }, { phone: "" }]) assert.equal(detailsError(good), null);
});

test("a malformed profile is never overwritten, and a new one starts with a name", async () => {
  for (const broken of ["candidate: [broken\n", "- a list\n"]) {
    await withProfile(broken, async ({ config, file }) => {
      assert.equal((await GET()).status, 409);
      assert.equal((await post({ name: "Synthetic Person" })).status, 409);
      assert.equal(readFileSync(file, "utf8"), broken);
      assert.deepEqual(readdirSync(config), ["profile.yml"]);
    });
  }
  await withProfile(undefined, async ({ config, read }) => {
    assert.equal((await post({ phone: "555-010-0100" })).status, 400);
    assert.deepEqual(readdirSync(config), []);
    assert.equal((await post({ name: "Synthetic Person" })).status, 200);
    assert.deepEqual(read(), { candidate: { full_name: "Synthetic Person" } });
  });
});

test("every evaluation mode that reads work authorization knows about later sponsorship", () => {
  for (const file of ["modes/oferta.md", "modes/es/oferta.md", "modes/ru/oferta.md", "batch/batch-prompt.md"]) {
    assert.match(readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8"), /`location\.sponsorship_later_in`/, file);
  }
});

test("target roles are saved one per line, and a scan offers them as keywords", async () => {
  await withProfile(SOURCE, async ({ read }) => {
    assert.equal((await (await GET()).json()).details.roles, "Data Engineer");
    const response = await post({ roles: " Data Engineer \r\n\nAnalytics Engineer\ndata engineer" });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).details.roles, "Data Engineer\nAnalytics Engineer");
    assert.deepEqual(read(), { ...yaml.load(SOURCE), target_roles: { primary: ["Data Engineer", "Analytics Engineer"] } });
    assert.deepEqual(profileRoleKeywords(read(), {}).roles, ["Data Engineer", "Analytics Engineer"]);
  });
});

test("roles keep what else the profile says about them, in any layout", () => {
  const archetypes = [{ name: "Data Engineer", fit: "primary" }, { name: "Platform Engineer", fit: "adjacent" }];
  const profile = { target_roles: { primary: ["Data Engineer"], archetypes } };
  assert.deepEqual(describedRoles(profile), ["Platform Engineer"]);
  assert.deepEqual(applyDetails(profile, { roles: "ML Engineer" }).target_roles, { primary: ["ML Engineer"], archetypes });
  assert.deepEqual(applyDetails(profile, { roles: "" }).target_roles, { archetypes });
  assert.deepEqual(applyDetails(profile, { phone: "555 010 0199" }).target_roles, profile.target_roles);
  assert.equal(readDetails({ target_roles: { primary: "Data Engineer" } }).roles, "Data Engineer");
  assert.equal(readDetails({ target_roles: ["Data Engineer", "ML Engineer"] }).roles, "Data Engineer\nML Engineer");
  for (const bad of [null, [], { target_roles: null }, { target_roles: { archetypes: "x" } }]) assert.deepEqual(describedRoles(bad), []);
  for (const bad of [["Data Engineer"], "-", "x".repeat(101), "a\tb", Array.from({ length: 21 }, (_, i) => `Role ${i}`).join("\n")]) {
    assert.ok(detailsError({ roles: bad }), String(bad).slice(0, 40));
  }
  assert.equal(detailsError({ roles: "" }), null);
});
