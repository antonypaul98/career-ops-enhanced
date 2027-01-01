import test from "node:test";
import assert from "node:assert/strict";
import { parseClosedOpenings } from "../../src/lib/pipeline-table.mjs";

test("the inbox reads the day each job was taken down, and survives a missing or damaged file", () => {
  const url = "https://jobs.lever.co/acme/1";
  const text = JSON.stringify({ version: 1, boards: {}, gone: { [url]: "2027-01-01T10:00:00.000Z", other: 5 } });
  assert.deepEqual([...parseClosedOpenings(text)], [[url, "2027-01-01"]]);
  for (const bad of [null, "", "{", "null", '{"version":2,"gone":{"a":"2027-01-01"}}', '{"version":1}']) assert.equal(parseClosedOpenings(bad).size, 0, String(bad));
});
