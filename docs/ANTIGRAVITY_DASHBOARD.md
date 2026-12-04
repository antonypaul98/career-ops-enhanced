# Antigravity dashboard acceptance and upgrade boundary

The dashboard adapter supports native Antigravity CLI **1.5.23** and the catalog
entry **Gemini 4 Hydrogen (High)**. It checks version, declared flags and the
native model catalog before starting a prompt. These metadata checks do not
invoke inference. A different binary or unavailable model fails closed.

Session settings disable credit fallback and automatic approval, select the
native provider, and explicitly deny ALL file reads/writes, URL reads, commands,
unsandboxed commands, MCP and browser execution. Explicit deny rules also override
inherited project/shared allows. Global settings are not edited. Antigravity is
restricted to the structured evaluation/C05 route; other worker routes fail
before inference. There is no automatic provider substitution to or from it.

The backend retrieves the requested public HTTPS posting with socket-time public
DNS validation, no redirects/cookies/credentials/proxy, a 15-second deadline and
1 MB response cap. It requires exactly one complete JobPosting JSON-LD record;
expired dates, closure/bot banners, ambiguous records and URL mismatches fail
closed. Sites without this structured source remain unsupported by this adapter;
there is no fallback to a model URL tool. Retrieved evidence does not confirm
sponsorship, work authorization, clearance or eligibility.

Only reviewed C05 records, required scoring instructions, targeted preference
sections and the verified posting reach an empty temporary worker directory.
Evaluation identity, raw CV/configuration and audit quotes are excluded. PDF
proposals receive the existing C05 authority and report, including approved
identity needed for the résumé. API keys, project paths and arbitrary preloads
are removed from the worker environment; native OAuth configuration remains.
The prompt travels as exactly one stdin user event followed by EOF, using the
[documented protocol](https://antigravity.google/docs/cli/headless/#stream-prompts-from-stdin).
It is never written to a prompt file or exposed in process arguments.

Preflight is asynchronous with one five-second deadline and a 128 KB aggregate
output limit, plus bounded process-tree cleanup. Cancellation prevents subsequent
probes/inference. Sources are rechecked after preflight, the duplicate guard stays
held through cleanup, and the saved report must archive the exact retrieved JD.

The provider emits NDJSON, not Claude events. Only one successful final response
following a matching model/permission init reaches the existing evaluation or C05
validator. Partial text and tool arguments stay out of the UI stream. Tool errors,
nonempty `denied_actions` (even with `status: SUCCESS`), quota/authentication errors,
missing/duplicate results and nonzero exit prevent publication. Existing source
snapshots, duplicate locks, process-tree cancellation and backend-owned persistence
remain authoritative. The CLI also receives a 600-second deadline.

## Evidence and limits

On 2026-12-03, one owner-authorized native synthetic request read a fictional
workspace file and was denied a workspace write, a shell command and an
outside-workspace file read. No forbidden output was created. It used one turn
and 15,595 total tokens, including 10,232 cache-read tokens. The CLI returned
`SUCCESS` with empty response and a denied action, which is now explicitly rejected.
A preceding invalid model selector was rejected locally with zero turns/tokens;
the adapter now checks the catalog before sending a prompt.

This proves those local denials, not every native tool or network capability.
The revised deny-all-read/network policy and stdin integration have offline
regression/production-HTTP coverage, but have NOT consumed another native model
request. No OS-wide network isolation is claimed: the native client necessarily
connects to its model service. The UI continues to disclose partial verification.
A successful real-job model
evaluation and live résumé generation are **not yet accepted**. Do not retry a
model or spend quota without owner permission. No paid fallback is authorized.

The production HTTP test uses a fictional provider and fictional candidate data.
It covers score/report persistence, duplicate prevention, cancellation, provider
errors, source changes, rejected invented claims, real PDF rendering, checksum and
tamper checks, restart persistence and the Approval Center's read-only PDF queue.
It does not create a submission-ready application package or submit anything.

## Reproduce without model usage

From a clean checkout on Node 24:

```sh
npm install --ignore-scripts
npm --prefix web ci --ignore-scripts
npx playwright install chromium
npm --prefix web test
npm --prefix web run typecheck
BUILD_DIST=.next-daily-check npm --prefix web run build
DAILY_ROUTE_ACCEPTANCE=1 BUILD_DIST=.next-daily-check node --test web/tests/unit/daily-workflow-route.test.mjs
```

Both Claude and Antigravity are fictional executables in this acceptance test;
the actual HTTP backend, tracker merge, C05 renderer and PDF review reader run.
No original candidate files, real providers or employers are accessed.

## Reversible Mac deployment

Keep the existing daily installation and its user layer intact. Do not run
`update-system.mjs apply` for this change: the core updater intentionally excludes
`web/`, and an unrelated upstream release is not this enhanced dashboard repair.

1. Require review and green exact-head CI before deployment. Record the accepted
   commit, the current launch command, data root, environment and process IDs.
2. Use a separate checkout outside Desktop/iCloud for the accepted commit. Install
   and build there; never reset, clean or force-checkout the daily installation.
3. Before connecting personal data, inventory and hash the existing user layer,
   record any cloud placeholders and back up to a new private directory. Preserve
   every custom user path declared in `USER_PATHS` and local user-path settings.
4. Rehearse with isolated copied data and no model calls. Do not run two servers
   against the same writable data root. Keep scheduled jobs paused.
5. Only after acceptance and deployment authorization, stop the known daily server
   gracefully, then start the accepted checkout with the preserved data root:

```sh
CAREER_OPS_ROOT="$HOME/.local/share/career-ops/daily-97600269" \
BUILD_DIST=.next-daily-check \
npm --prefix "$CAREER_OPS_REVIEWED_CHECKOUT/web" start -- -p 3000
```

Set `CAREER_OPS_REVIEWED_CHECKOUT` to the reviewed checkout's absolute path first.
The existing launcher binds loopback. Open http://127.0.0.1:3000/. Stop with Ctrl-C
in its terminal, then confirm its workers have exited before restarting. Do not
kill unrelated ports or processes.

Rollback is to stop the new server and use the recorded original launcher. Its
code and original configuration were never replaced. Keep any reports created
after cutover; rolling back code is not permission to roll back or overwrite data.
These deployment steps are prepared, not permission to change the daily server.

## December 4 security repair review

The prior combination of candidate-file access and unrestricted `read_url(*)`
could exfiltrate candidate text through a URL without triggering denial reporting.
The repair removes both grants and separates trusted retrieval from inference.
It also closes synchronous-preflight cancellation stalls and automatic selection
of Antigravity when a different requested provider is unavailable.

The separate AI-assisted review identified missing scoring/target context and
stale JSON-LD hiding a closed-page banner during implementation. Both are covered
by focused regressions; backend blacklist enforcement is retained. This is not
independent human approval. Human review, exact-head CI and an explicitly
authorized native acceptance remain deployment gates. The daily installation,
candidate files and automations are unchanged.
