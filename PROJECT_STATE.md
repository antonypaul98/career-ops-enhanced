# Enhanced Career Ops — current state

Repository: `antonypaul98/career-ops-enhanced`. Updated 2026-12-31. Live GitHub
overrides this file.

## Baseline

- Main `98415893` (PR #92), core 1.35.0, web 0.13.0.
- C02–C15 are accepted, 14 of 14, per `CHECKPOINT_STATE.json` on
  `records/live-checkpoints`. Main's copy of that file is an older snapshot.
- Work is now post-checkpoint: daily-use reliability first, then discovery.

## Open for review

| PR | What it does | Still unverified |
|----|--------------|------------------|
| #93 | Verifies blank Workday pages so those jobs can be scored; replaces #83, #86 | A live Workday posting |
| #94 | Uses the ATS's own employment type; replaces #57 | Live payloads |
| #95 | Runs due saved scans on macOS and Linux; reports outages as failures | A scheduled run on a physical Mac |

The three merge cleanly together. Combined local result: 11,888 passed, 0 failed.

## Open PRs already contained in main

Every commit of these is on main, so they can be closed without losing work:
#37, #39, #42, #43, #44, #45, #47, #48, #66, #67, #68, #69, #70, #71, #72, #73,
#74, #76, #77. The controls from #62 reached main through #64.
#30, #46 and #55 are planning documents that are not on main.

## Next

1. Verify #93 to #95 on the Mac after merge, using its normal network.
2. Keep non-US remote roles out of scheduled scans: a location rule of `remote`
   also admits postings such as "Remote - Poland".
3. Check that discovery and scoring handle a sparse master résumé honestly.

## Rules that still hold

Only synthetic fixtures are committed. Candidate facts, answers, application
content and evidence stay in private runtime data. No application is submitted
without explicit approval. macOS CI is not evidence about the physical Mac.
Release Please and Discord failures come from optional credentials, not product CI.
