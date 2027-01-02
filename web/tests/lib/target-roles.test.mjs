// A dashboard score compares a job with the user's own roles, never with the
// example roles the app ships in modes/_profile.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { dailyWorkflowFixture, postingUrl } from "../helpers/daily-workflow-fixture.mjs";
import { job } from "../helpers/posting-network-fixture.mjs";
import { antigravityContext } from "../../src/lib/antigravity-context.mjs";
import { parsePosting } from "../../src/lib/posting-snapshot.mjs";
import { buildPrompt } from "../../src/lib/run-prompts.mjs";
import { profileScoringRoles } from "../../src/lib/target-roles.mjs";

const repo = new URL("../../../", import.meta.url);
const template = fs.readFileSync(new URL("modes/_profile.template.md", repo), "utf8");
const example = fs.readFileSync(new URL("config/profile.example.yml", repo), "utf8");
const PROFILE = "candidate: {full_name: Synthetic Person}\ntarget_roles: {primary: [Data Engineer, Analytics Engineer]}\n";

function write(root, files) {
  const all = { "modes/_profile.template.md": template, "config/profile.example.yml": example, "config/profile.yml": PROFILE, ...files };
  for (const [name, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
}
function rolesWith(files) {
  const root = fs.mkdtempSync(path.join(tmpdir(), "career-ops-roles-"));
  try {
    write(root, files);
    return profileScoringRoles(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("the shipped table gives way to the roles in the profile; the user's own table never does", () => {
  const mine = ["Data Engineer", "Analytics Engineer"];
  assert.match(template, /## Your Target Roles/);
  assert.deepEqual(rolesWith({}), mine, "no modes/_profile.md");
  assert.deepEqual(rolesWith({ "config/profile.example.yml": "" }), mine, "no example to compare with");
  assert.deepEqual(rolesWith({ "modes/_profile.md": template }), mine);
  assert.deepEqual(rolesWith({ "modes/_profile.md": template.replace(/\n/g, "\r\n") + "\n## Notes from the web assistant\n- likes data\n" }), mine);
  assert.deepEqual(rolesWith({ "modes/_profile.md": "## Your Target Roles\n\n| Archetype | Axes |\n|---|---|\n\n## Other\ntext\n" }), mine, "a table with no rows");
  assert.deepEqual(rolesWith({ "modes/_profile.md": template.replace("**AI Platform / LLMOps Engineer**", "**Data Platform Engineer**") }), []);
  assert.deepEqual(rolesWith({ "modes/_profile.md": "## Your Target Roles\nPlatform Engineer\n" }), []);
});

test("nothing is claimed when the profile has no roles of the user's own", () => {
  for (const profile of [example, "candidate: {full_name: Synthetic Person}\n", "a: [broken", ""]) {
    assert.deepEqual(rolesWith({ "modes/_profile.md": template, "config/profile.yml": profile }), []);
  }
});

test("the scoring prompt names the user's roles, and only an evaluation does", () => {
  const args = { input: "https://example.com/job", memory: "", today: "2027-01-02", targetRoles: ["Data Engineer"] };
  assert.match(buildPrompt({ ...args, kind: "evaluate" }), /Target roles the user saved[^\n]*\["Data Engineer"\]/);
  assert.doesNotMatch(buildPrompt({ ...args, kind: "evaluate", targetRoles: [] }), /Target roles the user saved/);
  assert.doesNotMatch(buildPrompt({ ...args, kind: "pdf", input: "1" }), /Target roles the user saved/);
});

test("the tool-less worker gets the user's roles instead of the shipped table", async (t) => {
  const f = dailyWorkflowFixture("antigravity");
  t.after(f.close);
  // The fixture's own profile names one target role.
  write(f.root, { "modes/_profile.md": template, "config/profile.yml": fs.readFileSync(path.join(f.root, "config/profile.yml"), "utf8") });
  const { prompt } = await antigravityContext({ kind: "evaluate", root: f.root, posting: parsePosting(JSON.stringify(job), postingUrl), lang: { evalModeFile: "modes/oferta.md", output: "en" } });
  assert.match(prompt, /Target roles the user saved[^\n]*\["Python Data Engineer"\]/);
  const { preferences } = JSON.parse(prompt.slice(prompt.indexOf('\n{"mode":') + 1));
  assert.doesNotMatch(preferences, /LLMOps/);
  assert.match(preferences, /## Your Location Policy/);
});
