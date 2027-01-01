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
- A scheduled scan of `portals.yml` that could read none of its employers, or had none
  to read, is now reported as failed. Before, an outage showed as "0 matching roles".
  When only some fail, the message counts them and names up to five.
- Explore does not rotate: it already samples companies at random.
- Tested with synthetic directories only. Live boards and the Mac are unverified.

## Well-known US employers

- Every US-only search and scheduled full scan now first checks 73 reviewed US
  employers (33 Greenhouse, 9 Ashby, 2 Lever, 29 Workday), on top of the rotating
  slice, for the sources that are ticked. Before, each came round only once per lap
  of the directory. List and evidence: `data-static/us-employers.json`.
- Results show the employer's real name ("Bank of America", not "ghr"). A scheduled
  scan's message says how many were checked and names any that did not answer.
- A row needs a public job link found by web search that ties the board to the
  employer, and the board must be in the public directory. No board was opened from
  the build environment, so none is confirmed as answering today.
- Left out for lack of evidence, not because they are bad: MongoDB, Elastic,
  Snowflake, Notion, Cursor, Pinterest, Airbnb, Instacart, Roblox, SoFi, Rubrik,
  HPE, Target, Home Depot, T-Mobile, Equinix, Broadcom, Fiserv, Fidelity, Vanguard.

## SmartRecruiters

- Explore and scheduled scans now offer SmartRecruiters, on for new searches. Searches
  and scans saved earlier keep their own source list: edit one and tick it.
- No public company list exists for it, so the source is 20 reviewed employers in
  `data-static/us-employers.json` (ServiceNow, Visa, Experian, City of New York and
  others). All are read on every run, outside the company limit and the rotation.
- The reader ignored the publish date, so a fresh-only sweep would have dropped every
  role. It is read now, and the country code is spelled out.
- A role is scored from the public Posting API record, only when marked active.
- An employer whose board is empty is named as "no answer": a closed account may answer
  with zero jobs. Palo Alto Networks and San Francisco have the oldest evidence.
- Basis: the public Posting API in developers.smartrecruiters.com/docs/endpoints and
  /docs/objects. No usage terms or limit are stated there. Its robots.txt and the live
  feed could not be read from the build environment, so nothing here is confirmed live.

## Same job on two sources

- A job an employer lists on two hiring systems (Visa is read from both Workday and
  SmartRecruiters) reached the inbox twice, because only links were compared. Explore and
  scheduled full scans now keep one. Rule: `lib/same-opening.mjs`, copied to `web/src/lib`.
- Dropped only when employer, title and every US city and state agree, the other copy came
  from a different source, and it was found in the same run or saved in the last 30 days.
  Anything unclear is kept: no city, "2 Locations", remote beside office, other spellings
  of the employer. Two listings on one board are always kept.
- Not covered: the `portals` engine, roles already in the inbox, and plain "Remote, US".
- Tested with synthetic boards, and Explore in a real browser. Live boards are unverified.

## iCIMS

- Explore and scheduled scans now offer iCIMS (about 10,100 employer boards in the
  same public directory as the other sources). It is on for new searches. Searches
  and scans saved earlier keep their own source list: edit one and tick iCIMS.
- iCIMS roles show the employer's name from the posting, and can be scored: the
  public link is an empty frame, so scoring reads the inner page.
- US-only no longer drops "New Mexico", and a foreign country code in a posting
  (India "IN", Germany "DE") is no longer read as Indiana or Delaware.
- Not checked live: the build environment cannot reach `*.icims.com`, so neither
  the page shape nor each employer's robots.txt was read there. The parser rests on
  the live checks recorded in `providers/icims.mjs`.

## BambooHR

- Explore and scheduled scans now offer BambooHR (about 12,800 names in the same
  public directory; many no longer have a board). It is NOT ticked by default:
  neither its robots.txt nor its terms could be read from the build environment.
- Many boards keep the place in `atsLocation`, which was ignored, so US-only
  dropped their roles. Both records are read now.
- A matched role also gets its job text and employment type, and one whose record
  says it is no longer open is dropped. Scoring reads the employer's own detail
  record and refuses anything not marked open.
- The employer shows as its BambooHR account name ("acmefreight").
- Not checked live: `*.bamboohr.com` is unreachable here. Field names come from
  `modes/scan.md` and two public write-ups (github.com/job-data-labs/ats-job-board-apis,
  packagist.org/packages/plin-code/job-boards-bamboohr). The value "Open" for
  `jobOpeningStatus` is assumed; if it is wrong, BambooHR roles are dropped or
  refused, never wrongly kept.

## US-only

- US-only dropped roles whose board prints only "San Francisco", "Seattle", "NYC" or
  "Washington, D.C.", and kept "Bengaluru, IN", "Berlin, DE" and "Toronto, CA" as
  Indiana, Delaware and California. Both are fixed in Explore and scheduled scans.
  Ambiguous names alone (San Jose, Portland, Cambridge) still count as unknown.
- Workday roles open in several places were dropped when the board printed only
  "2 Locations" or no place, and any source's "Reston, VA · London" was read as one
  place. The link's own place ("/job/Reston-VA/") now fills the gap, and each place is
  judged alone. The link never overrules a stated place.
- The `portals` scan engine now applies the saved US-only, employment, sponsorship and
  clearance choices, and its result says how many roles they left out.
- A role open in a US place and a foreign one is kept even when the foreign country is
  named ("New York, NY; London, UK"). Before, naming the country dropped it. One office
  printed as two parts ("Boston · United Kingdom", "Kochi, IN · India"), "US hours" beside
  a foreign place, and any list naming a region such as Europe or "worldwide" stay out.
- Not covered: a comma-only list ("New York, London, UK") is still dropped, and the
  separate opt-in `location_filter.require_us_evidence` keeps its stricter rule.
- Tested with synthetic boards only.

## Source health

- The Portals page now shows, without contacting any board, what past scans recorded:
  per source when it last answered, companies read and not read, jobs seen and roles
  matched; and by name each well-known US employer and each `portals.yml` employer that
  did not answer, for how many scans in a row, and when it last did.
- The full sweep writes this to `data/source-health.json` (counts only) after each saved
  run, including one stopped at its time limit. Explore previews record nothing.
  `portals.yml` employers come from the existing `data/portal-health.tsv`.
- It starts empty and fills in from the next scheduled scan. Tested with synthetic data.

## Version label

- The version and commit in the corner label and in bug reports are now fixed when the
  app is built. Before, they were read from the checkout on every request, so after an
  update without a rebuild they named code that was not running.
- `coreVersion` is still read live, because the core scripts run from the checkout.

## Next

1. From a machine that can reach it, read `https://<employer>.bamboohr.com/robots.txt`
   and one `/careers/<id>/detail`. If both agree with the above, add BambooHR to
   `DEFAULT_ATS` in `web/src/lib/explore.ts`; if robots.txt forbids it, remove it.
2. Widen the sweep one source at a time where a lawful public company list exists.
3. Add Oracle Recruiting the same way (`dataset: null` in `SOURCES`, rows in
   `data-static/us-employers.json`). Public job links found on 2027-01-01: JPMorgan
   `jpmc.fa.oraclecloud.com` CX_1001, Oracle `eeho.fa.us2.oraclecloud.com` jobsearch, Ford
   `efds.fa.em5.oraclecloud.com` CX_1, Macy's `ebwh.fa.us2.oraclecloud.com` CX_1001. Read
   each robots.txt first, or leave it unticked. The build environment could
   not open them on 2027-01-01 (page access needs an approval nobody is there to give). Workable, Jobvite, Rippling and
   SuccessFactors have no public list either (404 on 2027-01-01).
4. After a first scheduled scan on the Mac, open Portals, see which well-known employers
   did not answer and fix or drop those rows. Then add the ones listed as left out.
5. Confirm the list above on the Mac.

## Rules that still hold

Only synthetic fixtures are committed. Candidate facts, answers, application
content and evidence stay in private runtime data. No application is submitted
without explicit approval. macOS CI is not evidence about the physical Mac.
Release Please and Discord failures come from optional credentials, not product CI.
