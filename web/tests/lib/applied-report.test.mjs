// The user's own "I sent this application" report: what is accepted, and that
// the core reads its date back as the day the application was really sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { previousAppliedNote, readAppliedReport } from "../../src/lib/applied-report.mjs";
import { saveStatus } from "../../src/lib/pipeline-status.mjs";
import { resolveAppliedDate } from "../../../followup-cadence.mjs";
import "../helpers/web-ts-alias-loader.mjs";

const { dispatch } = await import("../../src/app/actions/registry.ts");
const today = "2027-01-02";

test("a complete report is worded so the follow-up schedule counts from the day it was sent", () => {
  for (const proof of ["page", "email"]) {
    const report = readAppliedReport({ on: "2026-12-30", proof }, today);
    assert.equal(report.ok, true);
    assert.match(report.note, /self-reported/, "never worded as verified evidence");
    assert.deepEqual(resolveAppliedDate({ date: "2026-12-10", notes: `Remote; ${report.note}` }), {
      appliedDate: "2026-12-30",
      appDateSource: "notes",
    });
    assert.equal(previousAppliedNote(`Remote; ${report.note}; called back`), report.note);
  }
});

test("a report without a real past day, or without what the user saw, is refused", () => {
  for (const on of [undefined, "", "2026-02-30", "01/02/2027", "2027-01-03", 20270101]) {
    assert.equal(readAppliedReport({ on, proof: "page" }, today).ok, false, String(on));
  }
  for (const proof of [undefined, "", "yes", "constructor", "page | x"]) {
    assert.equal(readAppliedReport({ on: today, proof }, today).ok, false, String(proof));
  }
  for (const body of [null, true, "page", []]) assert.equal(readAppliedReport(body, today).ok, false);
});

test("only this module's own note is replaced by a correction", () => {
  assert.equal(previousAppliedNote("applied 2026-12-01 through a friend"), null);
  assert.equal(previousAppliedNote(undefined), null);
});

test("the report travels with the save, and only when there is one", async () => {
  const bodies = [];
  const request = async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return Response.json({ ok: true, status: bodies.at(-1).status });
  };
  await saveStatus("3", "Evaluated", "Applied", request, { on: today, proof: "email" });
  await saveStatus("3", "Applied", "Responded", request);
  assert.deepEqual(bodies, [
    { n: "3", status: "Applied", applied: { on: today, proof: "email" } },
    { n: "3", status: "Responded" },
  ]);
});

test("the assistant opens the role instead of claiming it recorded an application", () => {
  const pushed = [];
  const ctx = { applications: [], push: (path) => pushed.push(path), writeStatus: () => assert.fail("must not write") };
  const result = dispatch("setStatus", { n: "42", status: "applied" }, ctx);
  assert.equal(result.status, "done");
  assert.doesNotMatch(result.note, /marked/i);
  assert.deepEqual(pushed, ["/pipeline/42"]);
  assert.equal(dispatch("setStatus", { n: "../x", status: "Applied" }, ctx).status, "ignored");
  assert.equal(dispatch("setStatus", { n: "42", status: "Interview" }, ctx).status, "confirm");
});
