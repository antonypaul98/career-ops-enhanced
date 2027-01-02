// Scan keywords suggested from the user's own target roles. The filter used here is
// the scanner's own (tests/title-keywords-web-copy.test.mjs holds the copies equal).
import test from "node:test";
import assert from "node:assert/strict";
import { buildTitleFilter } from "../../src/lib/title-keywords.mjs";
import {
  excludedRoles, matchedKeyword, profileRoleKeywords, roleKeywords, usExclusions, usesStarterKeywords,
} from "../../src/lib/role-keywords.mjs";

const finds = (role, title) => buildTitleFilter({ positive: roleKeywords(role) })(title);

test("a role finds the same job under other levels, orders and spellings", () => {
  for (const [role, title] of [
    ["Senior Software Engineer", "Software Engineer II"],
    ["Senior AI Engineer", "Staff Software Engineer, AI Platform"],
    ["Backend Software Engineer", "Software Engineer - Back End"],
    ["Staff ML Engineer", "Machine Learning Engineer"],
    ["Full-Stack Developer", "Fullstack Developer"],
    ["Solutions Architect", "Cloud Solution Architect"],
    ["Site Reliability Engineer", "Senior SRE"],
    ["AI/ML Engineer", "ML Infrastructure Engineer"],
    ["C++ Engineer", "Software Engineer (C++)"],
    ["Senior Product Manager", "Product Manager, Growth"],
  ]) assert.equal(finds(role, title), true, `${role} should find ${title}`);
});

test("a role does not widen into other jobs", () => {
  for (const [role, title] of [
    ["Senior Software Engineer", "Mechanical Engineer"],
    ["Java Developer", "JavaScript Developer"],
    ["Data Engineer", "Database Engineer"],
    ["Product Manager", "Product Marketing Manager"],
    ["R Developer", "Senior Developer"],
    ["Staff Engineer", "Sales Engineer"],
    ["Lead Generation Specialist", "Next Generation Specialist"],
    ["AI Engineer", "Maintenance Engineer"],
  ]) assert.equal(finds(role, title), false, `${role} should not find ${title}`);
  assert.deepEqual([roleKeywords(""), roleKeywords("--"), roleKeywords(null)], [[], [], []]);
});

const example = {
  candidate: { full_name: "Jane Smith" },
  target_roles: {
    primary: ["Senior AI Engineer"],
    archetypes: [{ name: "AI Product Manager", level: "Senior", fit: "secondary" }],
  },
};

test("roles left over from the example profile are not taken for the user's", () => {
  const mine = {
    candidate: { full_name: "Test Person" },
    target_roles: { primary: ["Platform Engineer"], archetypes: [...example.target_roles.archetypes, { name: "Data Engineer" }] },
  };
  const result = profileRoleKeywords(mine, example);
  assert.deepEqual(result.roles, ["Platform Engineer", "Data Engineer"]);
  assert.deepEqual(result.keywords, ["Platform + Engineer", "word:Data + Engineer"]);
  assert.equal(profileRoleKeywords(example, example).status, "example");
  for (const bad of [null, [], {}, { target_roles: "x" }, { target_roles: { primary: "x", archetypes: [null, 3] } }]) {
    assert.deepEqual(profileRoleKeywords(bad, example), { status: "none", roles: [], keywords: [] });
  }
});

test("the starter list is recognised, also cut short, and a user's own list is not", () => {
  const starter = ["AI", "ML", "LLM", "Agent", "GenAI", "NLP", "KI", "Dozent", "Product Manager", "Automation"];
  assert.equal(usesStarterKeywords(starter, starter), true);
  assert.equal(usesStarterKeywords([...starter.slice(0, 8), "Rust"], starter), true);
  assert.equal(usesStarterKeywords(["AI", "ML", "Platform Engineer"], starter), false);
  assert.equal(usesStarterKeywords(undefined, starter), false);
});

test("an excluded word that hides a target role is named", () => {
  assert.deepEqual(excludedRoles(["Java", "word:Intern", "iOS"], ["Internal Tools Engineer", "Java Developer"]), [
    { word: "Java", role: "Java Developer" },
  ]);
});

test("a US exclude list drops German terms and words that hide the user's roles, and keeps the rest", () => {
  const before = ["Junior", "word:Intern", "Java", "iOS", "Werkstudent", "duales studium", "Night Shift"];
  const { keywords, removed, added } = usExclusions(before, ["iOS Engineer"]);
  assert.deepEqual(removed, ["Java", "iOS", "Werkstudent", "duales studium"]);
  assert.deepEqual(keywords.slice(0, 4), ["Junior", "word:Intern", "word:Java", "Night Shift"]);
  const keeps = buildTitleFilter({ negative: keywords });
  for (const title of ["JavaScript Engineer", "Internal Tools Engineer", "iOS Engineer", "General Applications Engineer"]) {
    assert.equal(keeps(title), true, title);
  }
  for (const title of ["Java Developer", "Software Engineer Co-op", "Join our Talent Community", "General Application", "Summer Internship"]) {
    assert.equal(keeps(title), false, title);
  }
  assert.ok(added.includes("word:Java") && added.includes("word:Co-op"));
  // Settled: a second pass has nothing left to change.
  assert.deepEqual(usExclusions(keywords, ["iOS Engineer"]), { keywords, removed: [], added: [] });
});

test("a US exclude list never hides a role the user wants", () => {
  const { keywords } = usExclusions(["Java"], ["Java Developer", "Data Science Intern", "Talent Community Manager"]);
  assert.deepEqual(excludedRoles(keywords, ["Java Developer", "Data Science Intern", "Talent Community Manager"]), []);
  assert.ok(keywords.includes("Internship"));
  assert.ok(usExclusions(undefined).keywords.includes("word:Intern"));
  // "Intern" alone already rejects the longer forms.
  assert.ok(!usExclusions(["Intern"]).added.some((word) => /intern/i.test(word)));
});

test("the keyword shown on a result is the one the scanner matched", () => {
  assert.equal(matchedKeyword("Software Engineer, Platform", ["Platform + Engineer"]), "Platform + Engineer");
  assert.equal(matchedKeyword("Nail Technician", ["AI"]), undefined);
});
