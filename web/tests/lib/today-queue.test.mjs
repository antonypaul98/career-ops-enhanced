import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { headlineParts, liveStage, pickLive } from "../../src/lib/home/today-queue.mjs";
import { todaySnapshot } from "../../src/lib/home/today-snapshot.mjs";

const read = (path) => readFileSync(new URL(`../../src/${path}`, import.meta.url), "utf8");

test("an open offer and an interview reach Today, offers first, newest first", () => {
  const applications = [
    { n: "1", status: "Interview", date: "2026-12-01" },
    { n: "2", status: "Applied", date: "2026-12-30" },
    { n: "3", status: "mülakat", date: "2026-12-20" },
    { n: "4", status: "Offer 2026-12-28", date: "2026-11-02" },
    { n: "5", status: "Hired", date: "2026-12-31" },
    { n: "6", status: "**Oferta**", date: "2026-11-09" },
    { n: "7", status: "Rejected", date: "2026-12-31" },
  ];
  const before = structuredClone(applications);
  const { live } = todaySnapshot({ applications, inbox: [] }, Number.parseFloat);
  assert.deepEqual(live.map((a) => a.n), ["6", "4", "3", "1"]);
  assert.deepEqual(pickLive(applications), live);
  assert.deepEqual(applications, before);
  assert.equal(liveStage("Evaluated"), null);
  assert.equal(liveStage(undefined), null);
});

test("the headline is never blank while any one section has something in it", () => {
  const none = { offers: 0, interviews: 0, due: 0, awaiting: 0, fresh: 0 };
  assert.deepEqual(headlineParts(none), []);
  for (const key of Object.keys(none)) {
    const parts = headlineParts({ ...none, [key]: 1 });
    assert.equal(parts.length, 1, key);
    assert.equal(parts[0].count, 1);
    assert.notEqual(parts[0].text, headlineParts({ ...none, [key]: 2 })[0].text, `${key} has a plural`);
  }
  assert.deepEqual(
    headlineParts({ offers: 1, interviews: 2, due: 3, awaiting: 4, fresh: 5 }).map((p) => `${p.count} ${p.text}`),
    ["1 offer to answer", "2 interviews in progress", "3 follow-ups due", "4 roles to decide on", "5 new matches this week"],
  );
});

test("Today is only 'all caught up' once follow-ups were really read", () => {
  const src = read("components/home/today-dashboard.tsx");
  assert.match(src, /allClear = headline\.length === 0 && followupState === "ready"/);
  assert.match(src, /d\.available === false/);
  assert.match(src, /catch\(\(\) => setFollowupState\("failed"\)\)/);
});

test("a Skip that was refused keeps the card and says why", () => {
  const src = read("components/home/decision-card.tsx");
  const save = src.indexOf("await saveStatus(app.n, app.status, status)");
  assert.ok(save > 0 && save < src.indexOf("setDone(status)"), "the card goes only after a confirmed save");
  assert.match(src, /role="alert"/);
});
