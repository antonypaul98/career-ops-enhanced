# Enhanced Career Ops — current state

Repository: `antonypaul98/career-ops-enhanced`. Updated 2027-01-02. Live GitHub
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

## The first score on a clean install

- With no `data/applications.md`, the first score was reported as saved but reached no tracker:
  `merge-tracker.mjs` found no file and stopped. It now starts one, with a URL column. Scores
  left waiting by this are added at the next score or merge. A tracker whose folder or link
  target is missing is reported, never replaced by an empty one.
- A waiting score whose CV, profile or scoring rules changed since is still never merged, but
  no longer blocks every later score. It stays in `batch/tracker-additions/` and is named.
- The dashboard says "saved" only when the score has left that folder.
- Checked through the production dashboard with a stand-in AI tool and synthetic data, on Linux.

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
- Tested with synthetic directories only. Live boards and the Mac are unverified.

## Keywords from the user's own roles

- The filter form (Explore, new and edited scheduled scans) offers the target roles in
  `config/profile.yml` as keywords, with Undo. Nothing is saved until the user saves. A
  scheduled scan that still runs on the starter list says so on its card.
- "Senior Platform Engineer" becomes `Platform + Engineer`: the level is left out, and for
  engineers, developers, architects and scientists the words may be in any order. Spelling
  variants (ML / Machine Learning) are added, never new skills. Rule: `web/src/lib/role-keywords.mjs`.
- Archetypes left over from the example profile are ignored here, by the title-fit chip and by
  the Explore fallback for an empty `portals.yml`.
- The form names an excluded word that hides a target role ("Java" and "Java Developer").
- Exclude has the same kind of button. On a list with German terms or words that hide a target
  role it takes those out and adds US student and "talent community" terms; on an empty list it
  offers a US start. It lists every change first and has Undo. The user's other words stay.
- The starter list's "Java " also rejected every "JavaScript" title, because spaces are trimmed.
  New installs get `word:Java`; an existing `portals.yml` or saved scan changes only by that button.
- `web/src/lib/title-keywords.mjs` is a byte-for-byte copy of the scanner's matcher.
- Checked in a real browser with a synthetic profile. Not tried on the Mac's saved scan.

## The example person in the user's profile

- The dashboard's first profile save started from `config/profile.example.yml`, so up to 29
  values of its example person (phone, links, career story, pay, "No sponsorship needed")
  stayed in the user's file, and the phone and links printed on tailored résumés. A new
  profile now takes only the app settings (language, spend tier, CV format).
- Profiles that already have them: Today and CV list the values and remove the ones the user
  leaves ticked, after a backup. Nothing is changed without that click. `doctor.mjs` names
  them too. Résumés leave such contact details out either way.
- Shown only when at least one value can only be the example person's, so a user who merely
  shares "United States" is never asked. Rule: `lib/example-profile.mjs`, copied to `web/src/lib`.
- Scores and application answers still read the file as it is until the user removes them.
  Whether the user's own profile on the Mac is affected is unknown.

## Your details

- Config has a form for name, email, phone, location, links and US work authorization, which
  before needed hand-editing `config/profile.yml`. Only edited fields are written, after a
  backup; a file that cannot be read is never overwritten. Rule: `web/src/lib/profile-details.mjs`.
- The form also takes target roles, one per line (`target_roles.primary`; `archetypes` are
  shown but not edited). Explore links to it when a profile has none. Setup on Today links to it too.
- New optional key `location.sponsorship_later_in`: countries where the user can start now but
  needs sponsorship later. Before, a US entry in `authorized_in` made scoring treat a "no
  sponsorship" posting as no problem for them. The rule is in the English, Spanish and Russian
  evaluation modes and the batch prompt. The wording was not tried with a live AI scoring run.
- Checked in a real browser with a synthetic profile, not on the Mac. The saved-scan
  sponsorship filter is separate and is not changed by this answer.

## Recording an application you sent yourself

- The dashboard refused "Applied" everywhere: the status menu, the Apply page's "Mark applied"
  button, and the assistant, which still said "Marked as Applied". Someone who applied on the
  employer's own site could not record it, so no follow-up was ever planned.
- Choosing Applied now asks for the day it was sent and what confirmed it (the site, or an
  email). It is saved in Notes as "self-reported", and the first follow-up counts from that day.
  Rule: `web/src/lib/applied-report.mjs`. Verified receipts keep their own path (docs/C13).
- A status change without those answers is still refused, and the assistant only opens the role.
- Checked in a real browser with synthetic data (the Apply page with a faked employer form).
- A job that was never scored can be recorded too: "I applied" on an inbox job, or "Record an
  application" on Pipeline for one found elsewhere. It gets one tracker row with score "N/A",
  leaves the inbox, and scoring it later fills in the same row. A job already in the tracker is
  shown instead, and its row is not changed (`merge-tracker.mjs --add-only`). A tracker without
  a URL column keeps the link in Notes. Rule: `web/src/lib/record-application.mjs`.
- Not covered: correcting the day does not move a follow-up date that was already planned.

## What Today shows

- Today now lists open offers and running interviews first, each with its next step. Before, an
  offer appeared nowhere, and Today could say "You're all caught up" to someone holding one.
- The headline names every kind of item waiting. It was blank when only scored roles waited.
  Rule: `web/src/lib/home/today-queue.mjs`.
- If follow-ups cannot be read, Today says so instead of "all caught up". A Skip that was not
  saved keeps the role and says why; before, the role vanished and came back later.
- Checked in a real browser with synthetic data, not on the Mac.
- Not covered: an answer-by date for an offer (none is stored), and a failed "new matches"
  read is still silent.

## Scores use the user's own target roles

- Scoring reads the "Your Target Roles" table in `modes/_profile.md`, which ships with the
  template author's AI roles, so other people's jobs were judged against those. When that table
  is missing or still the shipped one, a dashboard score now uses the roles in
  `config/profile.yml`. A table the user wrote always wins. Rule: `web/src/lib/target-roles.mjs`.
- Tested with stand-in AI tools that record what they are told. No live AI scoring run was made.
- Not covered: scores started from the command line or in a batch, scores saved earlier, and the
  shipped framing notes further down that file.

## Well-known US employers

- Every US-only search and scheduled full scan now first checks 193 reviewed US
  employers (69 Greenhouse, 17 Ashby, 22 Lever, 72 Workday, 13 iCIMS), on top of the rotating
  slice, for the sources that are ticked. Before, each came round only once per lap
  of the directory. List and evidence: `data-static/us-employers.json`.
- Results show the employer's real name ("Bank of America", not "ghr"). A scheduled
  scan's message says how many were checked and names any that did not answer.
- A row needs a public job link found by web search that ties the board to the
  employer, and the board must be in the public directory. No board was opened from
  the build environment, so none is confirmed as answering today.
- Added 2027-01-01: 40, among them MongoDB, Airbnb, Coinbase, Pinterest, Notion, Cursor,
  Adobe, Dell, HPE, Target, Fidelity, Vanguard, Fiserv and Broadcom.
- Added later on 2027-01-01: 47 more, among them Vercel, Cribl, PagerDuty, Chainguard,
  Perplexity, Red Hat, Morgan Stanley, GEICO, General Motors, Nasdaq, Zillow and Expedia.
- Added 2027-01-02: 20 on Lever, among them Veeva, Spotify, Shield AI, WHOOP, Sysdig,
  JumpCloud, AHEAD and Coalfire. Each posting was read, most from stored copies dated
  October 2026 to January 2027 or undated, so none is confirmed open. Rackspace and
  Belvedere Trading were left out: their postings did not load.
- Also added 2027-01-02: the first 13 on iCIMS (Atlassian, Stifel, W. R. Berkley, AmTrust,
  Cotiviti, HealthEdge, Origami Risk, Seismic, DrFirst, GreenSky, Concora Credit, C1,
  Western & Southern). Each posting was read from a stored copy and named a US place. Left
  out: Hyland, One Identity and HERE (the posting read was in India), Peraton, LMI and REI
  Systems (the postings read need a clearance), and MSCI, RealPage, Joby, ComPsych and
  Steampunk (postings did not load). W. R. Berkley and Concora Credit said "no sponsorship"
  on the posting read.
- Full scans skip Jobgether's Lever account (`LEVER_REPOSTERS` in `scan-ats-full.mjs`). It
  reposts other companies' jobs without naming them, so they cannot be confirmed at the
  employer. Its jobs already in the inbox stay, and are still checked for closure.
- Still left out, because no job link on the listed board was found: Elastic (only a
  referral board), Snowflake, Home Depot, T-Mobile, Equinix, Verizon, Zoom, Lowe's, Nike,
  Equifax, Fastly, Nuro, Fivetran. Morningstar's link is on a board the directory lacks, and
  Applied Intuition has links on two systems, so which one is current is unknown.
- Explore stops a source after 230 seconds by default. 72 Workday boards were not timed
  against live boards: if Explore often says Workday was stopped early, raise
  `scan.timeout_seconds` or trim the list. Scheduled scans have 25 minutes.
- Amazon is not offered: the amazon.jobs robots.txt could not be read from the build
  environment. `providers/amazon.mjs` stays for a board a user adds to `portals.yml`.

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

## Rippling

- Explore and scheduled scans now offer Rippling, read from 22 reviewed US employers
  (Opendoor, Root Insurance, Webull, Aerospike, Spectro Cloud, CBTS and others). No public
  company list exists. It is NOT ticked by default: its robots.txt and terms could not be
  read from the build environment (developer.rippling.com/documentation/job-board-api came
  back without its text).
- The list has no dates, so a fresh-only sweep would have dropped every role. A role that
  passes the title and place filters is now dated from its own record, which also gives the
  job text and employment type.
- The record has no open/closed field. A role is scored only when it is also on the
  employer's current board, under the same title.
- Each employer name and a US place was read on its own posting page on 2027-01-01, mostly
  from stored copies dated October 2026. Root Insurance was read from its board page. The
  record's fields come from one real public record. No scan has run against a live board.
- Left out: Malwarebytes, Anaconda, SmartSuite, Closinglock and Rippling itself (the link
  redirected, or the job was gone), Pythian and Corva (the posting read was not in the US).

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
- The directory lists 3,249 of its 10,108 iCIMS boards twice ("acme" and "careers-acme"), so
  a third of each scan re-read boards. Each is now read once: a lap is 6,859 boards. The
  other directories have no such repeats.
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
- Lever keeps the country in a separate field that was ignored, so a US role shown as
  "Plano", "Headquarters" or "Remote" counted as unknown and US-only dropped it. The
  country now fills that gap ("Plano, United States") and never overrules a stated place.
  The field was confirmed from a public sample of Lever postings (huggingface.co/datasets/
  logiover/lever-postings-scraper-sample-data), not from Lever's own documentation or a
  live board, which could not be read from the build environment.
- A Greenhouse role shown only as "Hybrid", "Remote", "Multiple Locations", "HQ" or with no
  place now takes the address of its office ("San Jose, CA, United States"), so US-only can
  judge it. A stated place is never changed. Whether the list answer carries `offices` could
  not be read from Greenhouse's documentation or a live board here; without them the separate
  office list is used as before, and a role with a blank place stays unknown.
- "Anywhere in the US", "United States, Canada", "New York, London, UK" and "San Francisco,
  CA, Dublin, Ireland" were dropped; they are kept now. In a comma list the foreign country
  owns the words before it, so "Boston, Lincolnshire, UK" and "Perth, WA, Australia" stay out.
- Not covered: a comma list whose foreign city is not a known one ("Austin, Texas,
  Manchester, UK") is still dropped, and the separate opt-in
  `location_filter.require_us_evidence` keeps its stricter rule.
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

## Saved jobs the employer took down

- A saved job stayed in the inbox for good after its employer removed it. A scheduled
  full scan now compares saved Greenhouse, Lever and Ashby jobs with the employer's
  complete board. A missing one moves to "no longer listed" in the inbox (one click shows
  it), and the scan's message counts new ones. `data/pipeline.md` is not changed, and a job
  that is listed again comes back.
- Besides the boards it reads anyway, each scheduled scan reads up to 100 more boards that
  only saved jobs are on, the longest unchecked first. Switched-off sources are not contacted.
- Saved Workday jobs are asked for one by one, by their own public record, up to 100 more
  a run. One is marked only when the record is gone or withdrawn and the employer's careers
  site still lists other jobs: a renamed site answers "not found" for everything.
- Saved SmartRecruiters jobs are asked for the same way, within the same 100. One is marked
  only when its public record says `active: false`. "Not found" is left as unknown, so a
  job whose record is deleted stays in the list: what a closed job really answers could
  not be read from the build environment.
- Never marked: a job on an empty or unreachable board, on a board with a link of unknown
  shape, or on a source that pages its results (iCIMS, BambooHR, Rippling). Greenhouse jobs on an employer's own site are checked only when a scan reads
  that employer. Rule: `lib/closed-openings.mjs`.
- Tested with synthetic boards, and the inbox in a real browser. Live boards are unverified.

## Unlisted Ashby roles

- Scans still offered a role Ashby marks `isListed: false`, though scoring and the
  liveness check already treat that as closed. Such roles are no longer offered, and a
  saved one moves to "no longer listed". A role without the mark is kept. Synthetic data only.

## Saved-scan lock on Windows

- A saved scan could stop with "EPERM" when two processes used the scan list at once: Windows
  answers that for a lock folder still being removed. It now waits, as the core locks do. Found
  by a failed Windows check on #114. A refusal that lasts is still reported.

## Stopping the dashboard

- Stopping `web/server.mjs` with SIGTERM or SIGHUP left its Next server running with the port,
  so a restart failed or the browser kept showing the old version. The stop is now passed on,
  and a server still busy after 10 seconds is ended. A scheduled scan that is running is not signalled.
- Checked on Linux with the production build, including an open request and an immediate
  restart. Not tried on the Mac. A dashboard started before this fix still leaves its server
  behind once; the next start now says how to end it.
- When the port is taken, `npm start` says whether Career Ops is already running there, its
  address and build, and how to stop it, or how to use another port. Before, only Next's
  "EADDRINUSE" text was shown. Rule: `web/src/lib/port-in-use.mjs`. The stop
  step names the process, which `/api/version` now reports; a dashboard built before this
  gets a command that finds it. Checked on Linux with the production build; the macOS
  (`lsof`) and Windows commands it prints were not tried.
- Not covered: a launcher killed with SIGKILL, and Windows.

## Next

1. From a machine that can reach it, read `https://www.amazon.jobs/robots.txt`. If it allows
   `/en/search.json`, offer Amazon with a US filter. Also read `https://<employer>.bamboohr.com/robots.txt`
   and one `/careers/<id>/detail`. If both agree with the above, add BambooHR to
   `DEFAULT_ATS` in `web/src/lib/explore.ts`; if robots.txt forbids it, remove it. Do the
   same for Rippling with `https://ats.rippling.com/robots.txt` and the page named above.
2. Widen the sweep one source at a time where a lawful public company list exists.
3. Do not offer Oracle Recruiting as a source: Oracle's documentation marks these job
   endpoints "only for Oracle internal use" (docs.oracle.com, Recruiting CE Job
   Requisitions, read 2027-01-01). `providers/oraclecloud.mjs` stays for boards a user adds
   to `portals.yml`. Workable, Jobvite and SuccessFactors have no public company list (404
   on 2027-01-01): reviewed rows, as for SmartRecruiters, are the way in, once the terms of
   each public feed have been read. Workable's help centre does document a public feed of
   published jobs (help.workable.com article 115012771647, no terms or limits stated), but
   three searches of its postings found mostly staffing agencies and small firms.
4. After a first scheduled scan on the Mac, open Portals, see which well-known employers
   did not answer and fix or drop those rows. Then add the ones listed as left out.
5. Confirm the list above on the Mac.
6. Ignore the example archetypes in `providers/_profile-keywords.mjs`.
7. Apply the same target-role rule to command-line and batch scoring (Step 0 in `modes/oferta.md`,
   its translations and `batch/batch-prompt.md`).
8. Open one closed SmartRecruiters job's public record
   (`api.smartrecruiters.com/v1/companies/<company>/postings/<id>`). If it answers "not
   found", treat that as closed too, under the same guard as Workday in `openingListed`.
9. Do this next: let the user store an answer-by date for an offer, and show it on Today.
10. Inbox Skip looks for `pipeline-lock.mjs` in the data folder (`api/inbox/skip/route.ts`), so it
    is refused when `CAREER_OPS_ROOT` holds data only. `rootScript("pipeline-lock")` is the fix.
11. Saving a score looks for the core scripts in the data folder (`evaluation-persist.mjs`), so it
    probably fails when `CAREER_OPS_ROOT` points at a folder with data only. Read, not reproduced.

## Optional, needs a free key

- USAJOBS (federal jobs) has an official search API (developer.usajobs.gov), but it needs a
  free key requested with an email address. Nothing is built for it. Most federal roles
  require US citizenship, so it helps only if that fits the user.

## Rules that still hold

Only synthetic fixtures are committed. Candidate facts, answers, application
content and evidence stay in private runtime data. No application is submitted
without explicit approval. macOS CI is not evidence about the physical Mac.
Release Please and Discord failures come from optional credentials, not product CI.
