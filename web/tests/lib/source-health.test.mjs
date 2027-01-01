import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readSourceHealth } from "../../src/lib/source-health.mjs";

test("portals.yml employers show their failure streak, and removed or disabled ones do not", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "web-source-health-"));
  try {
    fs.mkdirSync(path.join(root, "data"));
    fs.writeFileSync(path.join(root, "portals.yml"), "tracked_companies:\n  - name: Acme\n  - name: Steady\n  - name: Paused\n    enabled: false\njob_boards:\n  - name: Board\n");
    const day = (n) => `2027-01-0${n}T00:00:00.000Z`;
    fs.writeFileSync(path.join(root, "data", "portal-health.tsv"), [
      "timestamp\tcompany\tstatus",
      `${day(1)}\tAcme\treachable`, `${day(2)}\tAcme\tnetwork`, `${day(3)}\tAcme\tslug_gone`,
      `${day(1)}\tSteady\tserver`, `${day(3)}\tSteady\tempty`,
      `${day(3)}\tBoard\tunverified_zero`, `${day(3)}\tPaused\tnetwork`, `${day(3)}\tRemoved\tnetwork`, "broken row", "",
    ].join("\n"));
    fs.writeFileSync(path.join(root, "data", "source-health.json"), '{"version":1,"sources":[],"employers":{"x":null}}');
    const { sources, employers, portals } = readSourceHealth(root);
    assert.deepEqual([sources, employers.checked, portals.checked], [[], 0, 3]);
    assert.deepEqual(portals.silent, [
      { name: "Acme", lastRunAt: day(3), lastReadAt: day(1), failures: 2, reason: "page not found" },
      { name: "Board", lastRunAt: day(3), lastReadAt: null, failures: 1, reason: "no usable answer" },
    ]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
