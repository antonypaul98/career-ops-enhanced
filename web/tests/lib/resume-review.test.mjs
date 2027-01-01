import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as yaml from "js-yaml";
import { approvalIds, resumeGaps } from "../../src/lib/resume-review.mjs";
import { approveReviewItems, listReviewItems } from "../../../career-profile.mjs";

const CV = `# Synthetic Person

## Summary
- Builds internal tools.

## Experience

### Engineer | Example Co | 2024–present

### Analyst | Sample Inc | 2022–2024
- Maintained reports.

## Skills
- Languages: Python, SQL
`;
function fixture(t, cv = CV) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "career-ops-review-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "data"));
  const write = (text) => fs.writeFileSync(path.join(root, "cv.md"), text);
  write(cv);
  return { root, write, profile: () => yaml.load(fs.readFileSync(path.join(root, "data/career-profile.yml"), "utf8")) };
}
const byText = (items, text) => items.find((item) => item.text === text);

test("nothing is approved until a person approves it, and listing writes nothing", (t) => {
  const { root } = fixture(t);
  const { items } = listReviewItems(root);
  assert.ok(items.length > 0 && items.every((item) => !item.approved));
  assert.deepEqual(items.filter((item) => item.section === "skills").map((item) => item.text), ["Python", "SQL"]);
  assert.deepEqual(fs.readdirSync(path.join(root, "data")), []);
});

test("only the chosen facts are approved, with the job they belong to", async (t) => {
  const { root, profile } = fixture(t);
  const before = listReviewItems(root);
  const ids = approvalIds(before.items, new Set([byText(before.items, "Maintained reports.").id, byText(before.items, "SQL").id]));
  assert.equal(await approveReviewItems(root, { ids, sha256: before.sha256 }), 3);
  const approved = listReviewItems(root).items.filter((item) => item.approved).map((item) => item.text);
  assert.deepEqual(approved, ["Analyst | Sample Inc | 2022–2024", "Maintained reports.", "SQL"]);
  assert.equal(profile().experiences.length, 1);
});

test("a detail without its job heading is not saved", async (t) => {
  const { root } = fixture(t);
  const { items, sha256 } = listReviewItems(root);
  assert.equal(await approveReviewItems(root, { ids: [byText(items, "Maintained reports.").id, "unknown"], sha256 }), 0);
  assert.deepEqual(fs.readdirSync(path.join(root, "data")), []);
});

test("approval is refused when the CV changed after it was shown", async (t) => {
  const { root, write } = fixture(t);
  const { items, sha256 } = listReviewItems(root);
  write(CV.replace("Maintained reports.", "Led a team of 40."));
  await assert.rejects(approveReviewItems(root, { ids: items.map((item) => item.id), sha256 }), { code: "STALE_REVIEW" });
  assert.deepEqual(fs.readdirSync(path.join(root, "data")), []);
});

test("edited or moved facts need approval again; earlier approvals are kept", async (t) => {
  const { root, write } = fixture(t);
  const first = listReviewItems(root);
  await approveReviewItems(root, { ids: first.items.map((item) => item.id), sha256: first.sha256 });
  assert.ok(listReviewItems(root).items.every((item) => item.approved));
  write(CV.replace("- Maintained reports.", "- Maintained reports.\n- Automated exports."));
  const second = listReviewItems(root).items.filter((item) => !item.approved).map((item) => item.text);
  assert.deepEqual(second, ["Automated exports.", "Python", "SQL"]);
});

test("gaps name what is missing without proposing content", (t) => {
  const { root } = fixture(t);
  const gaps = resumeGaps(listReviewItems(root).items, { full_name: "Synthetic Person", email: "", linkedin: "" });
  assert.equal(gaps.length, 4);
  assert.match(gaps[0], /Engineer \| Example Co/);
  assert.match(gaps.join(" "), /education.*email.*LinkedIn/);
  assert.deepEqual(resumeGaps([], null).slice(0, 2), ["No work experience yet.", "No skills section. Job matching can't credit a skill that isn't listed."]);
});
