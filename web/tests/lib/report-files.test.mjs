// Tests for the shared `{n}-RESERVED.md` predicate. Imports report-files.mjs
// directly — it is THE definition for web/, consumed by both career-ops.ts
// (report lookup) and run-cli-support.mjs (the persistence gate), so a change
// here moves both consumers at once. That is the point: the two used to carry
// separate copies that already disagreed.
//
// Run:  node --test tests/lib/report-files.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { isReservedReportFile, reportNumberFromFile, findNumberedReportFile } from "../../src/lib/report-files.mjs";

test("a numbered sentinel is reserved", () => {
  // Given: what reserve-report-num.mjs actually writes to claim a number.
  assert.equal(isReservedReportFile("041-RESERVED.md"), true);
  assert.equal(isReservedReportFile("7-RESERVED.md"), true);
});

test("a real report is never reserved", () => {
  assert.equal(isReservedReportFile("027-cd-invest-2026-08-11.md"), false);
});

test("only a NUMBERED sentinel counts — the case the two old copies disagreed on", () => {
  // Given: nothing produces this today, but the predicates differed on it, which
  // is exactly the drift one definition exists to prevent.
  assert.equal(isReservedReportFile("notes-RESERVED.md"), false);
  assert.equal(isReservedReportFile("RESERVED.md"), false);
});

test("the match is anchored, so a lookalike name is not reserved", () => {
  assert.equal(isReservedReportFile("041-RESERVED.md.bak"), false);
  assert.equal(isReservedReportFile("041-RESERVED-notes.md"), false);
  assert.equal(isReservedReportFile("x041-RESERVED.md"), false);
});

test("only the basename is examined, so a full path works", () => {
  // Given: career-ops.ts passes a resolved path, run-cli-support.mjs a bare name.
  assert.equal(isReservedReportFile("/root/reports/041-RESERVED.md"), true);
  assert.equal(isReservedReportFile("/root/reports/027-acme-2026-08-11.md"), false);
});

test("manifest report lookup ignores colliding tracker row ids and fails closed on ambiguous files", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "co-report-number-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "reports"));
  fs.mkdirSync(path.join(root, "data"));
  fs.writeFileSync(path.join(root, "data/applications.md"), "| 2 | [003](../reports/003-other.md) |\n");
  const report = path.join(root, "reports/002-selected.md");
  fs.writeFileSync(report, "# Selected report");
  fs.writeFileSync(path.join(root, "reports/002-RESERVED.md"), "");
  fs.writeFileSync(path.join(root, "reports/003-other.md"), "# Other report");
  assert.equal(reportNumberFromFile(report), "002");
  assert.equal(reportNumberFromFile("002-RESERVED.md"), null);
  assert.equal(findNumberedReportFile(root, "2"), report);
  assert.equal(findNumberedReportFile(root, "002"), report);
  assert.equal(findNumberedReportFile(root, "2/../../../etc/passwd"), null);
  fs.writeFileSync(path.join(root, "reports/2-duplicate.md"), "# Duplicate");
  assert.equal(findNumberedReportFile(root, "2"), null);
});

test("manifest report lookup refuses a symlink leaf or an escaped report directory", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "co-report-path-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "co-report-outside-"));
  t.after(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); });
  fs.mkdirSync(path.join(root, "reports"));
  const external = path.join(outside, "001-external.md");
  fs.writeFileSync(external, "# External");
  fs.symlinkSync(external, path.join(root, "reports/001-linked.md"));
  assert.equal(findNumberedReportFile(root, "1"), null);
  fs.rmSync(path.join(root, "reports"), { recursive: true });
  fs.symlinkSync(outside, path.join(root, "reports"));
  assert.equal(findNumberedReportFile(root, "1"), null);
});
