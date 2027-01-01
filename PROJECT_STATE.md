# Enhanced Career Ops — current state

Repository: `antonypaul98/career-ops-enhanced`. Updated 2027-01-01. Live GitHub
overrides this file.

## Baseline

- PRs #93 to #99 are merged. Core 1.35.0, web 0.13.0.
- C02–C15 are accepted, 14 of 14, per `CHECKPOINT_STATE.json` on
  `records/live-checkpoints`. Main's copy of that file is an older snapshot.
- Combined local result for #93 to #99: 11,893 passed, 0 failed. CI passed on
  Linux, Windows and macOS for each.

## Merged, still to confirm on the physical Mac

- #93: score a live Workday posting. #83 and #86 are superseded.
- #94: live employment types. #57 is superseded.
- #95: an automatic scheduled scan.
- #97: contact details print on a tailored résumé made in the dashboard.
- #98: a scheduled scan keeps only US roles.
- #99: approve résumé facts on the CV page.

## Open PRs already contained in main

Every commit of these is on main, so they can be closed without losing work:
#37, #39, #42, #43, #44, #45, #47, #48, #66, #67, #68, #69, #70, #71, #72, #73,
#74, #76, #77. The controls from #62 reached main through #64.
#30, #46 and #55 are planning documents that are not on main.

## Scheduled scan coverage

- Each saved scan now continues through every company directory and wraps around,
  with its own place per source in `data/scan-rotation.json`
  (`scan-ats-full.mjs --rotate <name>`, used by the scheduler). Before, every run
  re-read the first N names of an alphabetical list.
- A run stopped at the 25-minute limit saves its roles and its place, and is
  reported as stopped. Before, its roles were lost and it showed as a success.
- Explore is unchanged: it already samples companies at random.
- Tested with synthetic directories only. Live boards and the Mac are unverified.

## Next

1. Offer iCIMS, which the sweep already supports, in Explore and schedules. Then
   BambooHR, also supported by the sweep.
2. Widen the sweep one source at a time where a lawful public company list exists.
3. `/api/version` reports the checkout's commit, not the running build, so it can
   name a version that is not being served. Report the build's own commit.
4. Apply the #98 filters to the `portals` scan engine.
5. Confirm the list above on the Mac.

## Rules that still hold

Only synthetic fixtures are committed. Candidate facts, answers, application
content and evidence stay in private runtime data. No application is submitted
without explicit approval. macOS CI is not evidence about the physical Mac.
Release Please and Discord failures come from optional credentials, not product CI.
