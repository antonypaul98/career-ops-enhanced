// Client-safe types + codec for the Explorer (job discovery). NO node imports —
// both client components and server routes import this for the shared shapes, so
// the filter contract, the discovered-offer shape, and the stream-event grammar
// can never drift between the two halves. Server-only logic (spawning the scanner,
// writing temp files) lives in lib/core/{scan,portals,pipeline}.ts.

export type EmploymentKind = "c2c" | "full_time" | "unknown";

export type AtsSource = "greenhouse" | "lever" | "ashby" | "workday" | "icims" | "smartrecruiters" | "bamboohr" | "rippling";
export const ATS_SOURCES: AtsSource[] = ["greenhouse", "lever", "ashby", "workday", "icims", "smartrecruiters", "bamboohr", "rippling"];
// Ticked for a new search. BambooHR and Rippling are opt-in: their robots.txt and
// terms have not been confirmed yet (PROJECT_STATE.md).
export const DEFAULT_ATS: AtsSource[] = ["greenhouse", "lever", "ashby", "workday", "icims", "smartrecruiters"];
export const ATS_LABEL: Record<AtsSource, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  workday: "Workday",
  icims: "iCIMS",
  smartrecruiters: "SmartRecruiters",
  bamboohr: "BambooHR",
  rippling: "Rippling",
};

/** The full UI filter state. The keyword/location lists mirror scan.mjs's
 *  buildTitleFilter / buildLocationFilter semantics; sinceDays/ats/limitPerAts map
 *  to scan-ats-full.mjs's --since / --ats / --limit. */
export type ExploreFilters = {
  positive: string[];
  negative: string[];
  allow: string[];
  block: string[];
  blockHard: string[];
  alwaysAllow: string[];
  usOnly: boolean;
  employmentTypes: EmploymentKind[];
  requireSponsorship: boolean;
  noClearance: boolean;
  sinceDays: number;
  ats: AtsSource[];
  limitPerAts: number;
};

export const DEFAULT_FILTERS: ExploreFilters = {
  positive: [],
  negative: [],
  allow: [],
  block: [],
  blockHard: [],
  alwaysAllow: [],
  // This fork targets USA job discovery and the candidate's selected role types.
  usOnly: true,
  // Broad discovery: missing visa/clearance/type evidence must not hide a job.
  // Eligibility remains separately verified before any application.
  employmentTypes: ["c2c", "full_time", "unknown"],
  requireSponsorship: false,
  noClearance: false,
  sinceDays: 7,
  ats: [...DEFAULT_ATS],
  limitPerAts: 150,
};

/** Banded title-vs-profile overlap (web/src/lib/title-fit.mjs). Words, not
 *  numbers, so it can't be mistaken for the evaluation's real 1–5 / A–F. */
export type FitBand = "strong" | "related" | "weak";

export type DiscoveredOffer = {
  url: string;
  company: string;
  title: string;
  location: string;
  /** YYYY-MM-DD, or "" when the engine reported n/a (AI offers always "") */
  postedAt: string;
  ats: string;
  source: string;
  /** which positive keyword matched the title (transparency, e.g. "ai" in "Nail") */
  matchedKeyword?: string;
  /** Evidence-derived preview classification; unknown is never marketed as C2C. */
  employmentType?: EmploymentKind;
  sponsorship?: "offered" | "not_offered" | "unknown";
  clearance?: "not_required" | "required" | "unknown";
  /** free, zero-token triage hint computed at discovery time from the posting
   *  TITLE vs config/profile.yml target roles (#3260). Recommendation layer
   *  only — never filters or orders anything; Evaluate gives the real A–F.
   *  Scan offers only; AI offers already carry why + confidence. */
  fit?: { band: FitBand; score: number };
  /** optional free-text ranking signal preserved to pipeline.md by the canonical
   *  writer (scan.mjs formatPipelineOffer). Generic and source-agnostic — an
   *  importer can attach a note; the deterministic scan omits it. */
  note?: string;
  // ── AI-search (modes/discover.md) additions — all optional, so the
  //    deterministic scan offer is unaffected (fields simply absent). ──
  /** present ONLY on AI offers → drives the "unverified" badge. AI finds can't be
   *  liveness-confirmed (AGENTS.md); the scan hits a live ATS API so it omits this. */
  verification?: "unconfirmed";
  /** one-line "why it matched" judgment (the thing a deterministic scan can't give) */
  why?: string;
  /** human freshness ("~5d ago", "unknown") shown when postedAt is "" */
  postedHint?: string;
  confidence?: "low" | "medium" | "high";
};

/** The two discovery surfaces: free deterministic Scan vs token-spending AI search. */
export type ExploreMode = "scan" | "ai";

/** Stream event grammar (NDJSON). `kind` discriminates. Discovery is FREE — the
 *  terminal `done` always carries cost {tokens:0, usd:0}. */
export type ScanEvent =
  | { kind: "start"; ats: string[]; sinceDays: number; limit: number; free: true }
  | { kind: "atsStart"; ats: string; companies: number }
  | { kind: "progress"; ats: string; scanned: number; total: number; matches: number }
  | { kind: "atsDone"; ats: string; unreachable: number }
  | { kind: "offer"; offer: DiscoveredOffer }
  | {
      kind: "summary";
      companiesScanned: number;
      unreachable: number;
      matches: number;
      // Authoritative degraded-vs-empty signals from the scanner's --json mode (#1199).
      // Absent on older local checkouts (the legacy human-stdout parse can't supply them).
      companiesAvailable?: number;
      capHit?: boolean;
      datasetStatus?: Record<string, "ok" | "stale" | "empty">;
      postingsDroppedNoDate?: number;
      // Sources whose results are missing (ran out of time or crashed) while the
      // others finished — a partial result, never "all caught up".
      incomplete?: string[];
    }
  | { kind: "log"; line: string }
  | { kind: "error"; message: string }
  | { kind: "done"; count: number; offers: DiscoveredOffer[]; cost?: { tokens: number; usd: number } };

// cleanChips is defined in clean-chips.mjs (plain JS) so it can be shared
// with the test suite without a TypeScript runner. Import for internal use
// and re-export for external consumers (filter-builder.tsx, etc.).
import { cleanChips } from "./clean-chips.mjs";
export { cleanChips };

function clampNum(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, Math.round(n)));
}

function cleanAts(v: unknown): AtsSource[] {
  if (!Array.isArray(v)) return [...DEFAULT_ATS];
  const out = v
    .map((a) => String(a).toLowerCase())
    .filter((a): a is AtsSource => (ATS_SOURCES as string[]).includes(a));
  return out.length ? Array.from(new Set(out)) : [...DEFAULT_ATS];
}

/** Apply a (possibly partial) action/assistant patch onto a base. The assistant
 *  emits {positive,negative,allow,block,alwaysAllow,since,ats,limit}. With
 *  merge=true, list fields are ADDED to the base; otherwise the given fields
 *  REPLACE. Unspecified fields are left as-is. */
export function parseExplorePatch(
  raw: Record<string, unknown>,
  base: ExploreFilters = DEFAULT_FILTERS,
  merge = false,
): ExploreFilters {
  const next: ExploreFilters = { ...base, ats: [...base.ats] };
  const lists: [keyof ExploreFilters, string][] = [
    ["positive", "positive"],
    ["negative", "negative"],
    ["allow", "allow"],
    ["block", "block"],
    ["blockHard", "blockHard"],
    ["alwaysAllow", "alwaysAllow"],
  ];
  for (const [field, key] of lists) {
    if (raw[key] === undefined) continue;
    const incoming = cleanChips(raw[key]);
    next[field] = (merge ? cleanChips([...(base[field] as string[]), ...incoming]) : incoming) as never;
  }
  if (raw.since !== undefined) next.sinceDays = clampNum(raw.since, 1, 60, base.sinceDays);
  if (raw.sinceDays !== undefined) next.sinceDays = clampNum(raw.sinceDays, 1, 60, base.sinceDays);
  if (raw.limit !== undefined) next.limitPerAts = clampNum(raw.limit, 50, 500, base.limitPerAts);
  if (raw.limitPerAts !== undefined) next.limitPerAts = clampNum(raw.limitPerAts, 50, 500, base.limitPerAts);
  if (raw.ats !== undefined) next.ats = cleanAts(raw.ats);
  if (raw.usOnly !== undefined) next.usOnly = raw.usOnly === true || raw.usOnly === "true";
  if (raw.requireSponsorship !== undefined) next.requireSponsorship = raw.requireSponsorship === true || raw.requireSponsorship === "true";
  if (raw.noClearance !== undefined) next.noClearance = raw.noClearance === true || raw.noClearance === "true";
  if (raw.employmentTypes !== undefined) {
    const kinds = Array.isArray(raw.employmentTypes) ? raw.employmentTypes : [];
    next.employmentTypes = [...new Set(kinds.filter((k): k is EmploymentKind => k === "c2c" || k === "full_time" || k === "unknown"))];
  }
  return next;
}

/** URL <-> filters codec (so a search is shareable/restorable). */
export function filtersToParams(f: ExploreFilters): string {
  const sp = new URLSearchParams();
  if (f.positive.length) sp.set("q", f.positive.join(","));
  if (f.negative.length) sp.set("not", f.negative.join(","));
  if (f.allow.length) sp.set("loc", f.allow.join(","));
  if (f.block.length) sp.set("noloc", f.block.join(","));
  if (f.blockHard.length) sp.set("hardno", f.blockHard.join(","));
  if (f.alwaysAllow.length) sp.set("home", f.alwaysAllow.join(","));
  if (f.usOnly !== DEFAULT_FILTERS.usOnly) sp.set("us", String(f.usOnly));
  if (f.requireSponsorship !== DEFAULT_FILTERS.requireSponsorship) sp.set("sponsor", String(f.requireSponsorship));
  if (f.noClearance !== DEFAULT_FILTERS.noClearance) sp.set("noclear", String(f.noClearance));
  if (f.employmentTypes.join(",") !== DEFAULT_FILTERS.employmentTypes.join(",")) sp.set("types", f.employmentTypes.join(",") || "none");
  if (f.sinceDays !== DEFAULT_FILTERS.sinceDays) sp.set("since", String(f.sinceDays));
  if ([...f.ats].sort().join() !== [...DEFAULT_ATS].sort().join()) sp.set("ats", f.ats.join(","));
  if (f.limitPerAts !== DEFAULT_FILTERS.limitPerAts) sp.set("limit", String(f.limitPerAts));
  return sp.toString();
}

export function paramsToFilters(sp: URLSearchParams, base: ExploreFilters = DEFAULT_FILTERS): ExploreFilters {
  const split = (s: string | null) => (s ? s.split(",") : undefined);
  return parseExplorePatch(
    {
      positive: split(sp.get("q")),
      negative: split(sp.get("not")),
      allow: split(sp.get("loc")),
      block: split(sp.get("noloc")),
      blockHard: split(sp.get("hardno")),
      alwaysAllow: split(sp.get("home")),
      usOnly: sp.get("us") ?? undefined,
      requireSponsorship: sp.get("sponsor") ?? undefined,
      noClearance: sp.get("noclear") ?? undefined,
      employmentTypes: sp.has("types") ? (sp.get("types") === "none" ? [] : split(sp.get("types"))) : undefined,
      since: sp.get("since") ?? undefined,
      ats: split(sp.get("ats")),
      limit: sp.get("limit") ?? undefined,
    },
    base,
  );
}

/** AI-search URL codec (so an AI hunt is shareable/restorable). */
export function aiToParams(intent: string): string {
  const sp = new URLSearchParams();
  sp.set("mode", "ai");
  if (intent.trim()) sp.set("intent", intent.trim());
  return sp.toString();
}

export function paramsToAi(sp: URLSearchParams): string | null {
  if (sp.get("mode") !== "ai") return null;
  return sp.get("intent") ?? "";
}

/** Is the search broad enough that "nothing found" means "you're current"
 *  (good news) rather than "loosen your filters" (actionable)? */
export function isBroadSearch(f: ExploreFilters): boolean {
  return f.positive.length <= 1 && f.block.length === 0 && f.allow.length === 0 && !f.usOnly && f.employmentTypes.length === 0 && !f.requireSponsorship && !f.noClearance;
}
