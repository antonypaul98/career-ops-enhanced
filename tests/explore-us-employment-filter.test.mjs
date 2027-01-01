import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { employmentVerdict, clearanceVerdict, sponsorshipVerdict } from "../lib/explore-qualifier.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const hasWeb = existsSync(join(ROOT, "web", "src"));
const { usLocationVerdict, matchesExploreQualifications } = hasWeb
  ? await import("../web/src/lib/explore-qualifier.mjs") : {};

test("USA-only accepts explicit states, DC, and US remote, not ambiguous remote", { skip: !hasWeb }, () => {
  for (const loc of ["Austin, TX", "New York, NY", "California", "Washington, DC", "Remote - United States", "Remote, USA", "Chicago, Illinois", "Albuquerque, New Mexico", "US-TX-Austin"]) {
    assert.equal(usLocationVerdict(loc), "us", loc);
  }
  for (const loc of ["London, UK", "Remote, India", "Toronto, Canada", "US / Europe", "Mexico City, Mexico"]) {
    assert.equal(usLocationVerdict(loc), "non_us", loc);
  }
  for (const loc of ["Remote", "Worldwide", "", "CA", "Georgia", "Dublin", "Remote, unspecified"]) {
    assert.notEqual(usLocationVerdict(loc), "us", loc);
  }
});

test("USA-only keeps bare US cities and never reads a foreign country code as a state", { skip: !hasWeb }, () => {
  const expected = {
    us: ["San Francisco", "NYC", "Seattle", "Remote - Chicago", "Washington, D.C.", "Spokane, Washington", "Paris, TX", "Dublin, CA", "Vancouver, Washington",
      "New London, CT", "Indianapolis, IN", "Wilmington, DE", "Ontario, CA", "San Francisco, CA | London", "Austin, TX; Bengaluru, IN", "Toronto, San Francisco, CA"],
    non_us: ["Bengaluru, IN", "Pune, Maharashtra, IN", "Berlin, DE", "Toronto, CA", "Vancouver, CA", "Waterloo, ON, CA", "Bogotá, CO", "Boston, GB", "London", "San Jose, Costa Rica"],
    unknown: ["San Jose", "Portland", "Cambridge", "Birmingham", "Remote - North America"],
  };
  for (const [verdict, places] of Object.entries(expected)) for (const loc of places) assert.equal(usLocationVerdict(loc), verdict, loc);
});

test("USA-only keeps a role open in a US place and a foreign one, whether or not the foreign country is named", { skip: !hasWeb }, () => {
  const expected = {
    us: ["New York, NY; London, UK", "London, United Kingdom · Austin, TX", "San Jose, CA; Toronto, Canada", "Remote - US or Canada", "England · United States · Remote",
      "San Francisco | Bengaluru, India", "Boston, MA · Canada", "Dublin, Ireland / Dublin, OH", "New Mexico or Mexico", "San Francisco · United States · London · United Kingdom"],
    non_us: ["Boston · United Kingdom", "Kochi, IN · India", "Mannheim, DE; Munich, Germany", "Halifax, CA · Canada", "Pune, India | US time zones", "Canada or non-US",
      "Remote, India & US hours", "New York, UK", "Paris, France · Berlin, Germany", "US / Europe", "United States, Canada or worldwide"],
  };
  for (const [verdict, places] of Object.entries(expected)) for (const loc of places) assert.equal(usLocationVerdict(loc), verdict, loc);
});

test("USA-only keeps 'anywhere in the US' and comma-only lists that plainly include a US place", { skip: !hasWeb }, () => {
  const expected = {
    us: ["Anywhere in the US", "Remote - Anywhere in the United States", "Anywhere (USA)", "United States - Anywhere", "Global HQ - Atlanta, GA",
      "United States, Canada", "Remote (US), Remote (Canada)", "New York, London, UK", "San Francisco, CA, Dublin, Ireland", "Denver, Toronto, ON, Canada",
      "London, UK, New York, NY", "Austin, Texas, United States, London, England, United Kingdom"],
    non_us: ["Anywhere", "Anywhere in the world", "Anywhere, US hours", "Anywhere in US time zones", "Anywhere outside the US", "Anywhere in the US or Europe", "US / Anywhere",
      "Boston, Lincolnshire, UK", "Austin, Manitoba, Canada", "Perth, WA, Sydney, NSW, Australia", "Coimbatore, TN, Kochi, KL, India", "Milan, MI, Italy",
      "Remote, India, supporting US", "Austin, TX, GB", "New York, UK"],
  };
  for (const [verdict, places] of Object.entries(expected)) for (const loc of places) assert.equal(usLocationVerdict(loc), verdict, loc);
});

test("explicit C2C is distinct from W2-only, 1099, unspecified contract, and negated C2C", () => {
  assert.equal(employmentVerdict({ title:"Data Engineer - C2C", description:"Corp to corp engagement" }), "c2c");
  assert.equal(employmentVerdict({ title:"Data Engineer", description:"C2C accepted. Remote in USA." }), "c2c");
  for (const description of ["Contract only, 1099 accepted", "No C2C applicants", "C2C not accepted", "W2 only", "Contract to hire"]) {
    assert.equal(employmentVerdict({ title:"Data Engineer", description }), "unknown", description);
  }
});

test("full-time detected from positive evidence, not from full-time contract hours", () => {
  assert.equal(employmentVerdict({title:"Senior Data Engineer - Full-time"}), "full_time");
  assert.equal(employmentVerdict({title:"Data Engineer",description:"Permanent employee position"}), "full_time");
  assert.equal(employmentVerdict({title:"Full-time contract consultant"}), "unknown");
  assert.equal(employmentVerdict({title:"Data Engineer",description:"We are hiring engineers"}), "unknown");
});

test("explicit ATS FULL_TIME overrides generic part-time salary boilerplate, not role contradictions", () => {
  const capitalOneBoilerplate =
    "The minimum and maximum full-time annual salaries for this role are listed below. " +
    "Salaries for part-time roles will be prorated based upon the agreed number of hours. " +
    "Eligibility varies based on full or part-time status.";
  for (const employmentType of ["FULL_TIME", "full_time", "Full time", "full-time"]) {
    assert.equal(employmentVerdict({ title: "Data Engineer 5", employmentType,
      description: capitalOneBoilerplate }), "full_time", employmentType);
  }
  // Salary boilerplate is NOT role-specific employment confirmation.
  assert.equal(employmentVerdict({ title: "Data Engineer 5", description: capitalOneBoilerplate }), "unknown");
  assert.equal(employmentVerdict({ employmentType: "unknown", description: capitalOneBoilerplate }), "unknown");
  for (const description of [
    "This role is part-time. The job offers full-time benefits.",
    "Part-time position with full-time benefits.",
    "This position is not a full-time position.",
    "Full-time employment is unavailable.",
    "Full-time contract consultant.",
  ]) {
    assert.equal(employmentVerdict({ employmentType: "FULL_TIME",
      description }), "unknown", description);
  }
  assert.equal(employmentVerdict({ employmentType: "CONTRACT",
    description: "Permanent employee position" }), "unknown");
});

test("selected C2C plus full-time rejects unknown and foreign posts", { skip: !hasWeb }, () => {
  const f = {usOnly:true,employmentTypes:["c2c","full_time"]};
  assert.equal(matchesExploreQualifications({location:"Austin, TX",employmentType:"c2c"},f),true);
  assert.equal(matchesExploreQualifications({location:"Remote, USA",employmentType:"full_time"},f),true);
  assert.equal(matchesExploreQualifications({location:"Remote",employmentType:"c2c"},f),false);
  assert.equal(matchesExploreQualifications({location:"Paris, France",employmentType:"c2c"},f),false);
  assert.equal(matchesExploreQualifications({location:"Austin, TX",employmentType:"unknown"},f),false);
  assert.equal(matchesExploreQualifications({location:"Austin, TX"},f),false);
  assert.equal(matchesExploreQualifications({location:"Austin, TX",employmentType:"unknown"},{...f,employmentTypes:["unknown"]}),true);
});

test("scanner sends only category labels, never full private job text; approval files untouched", { skip: !hasWeb }, () => {
  const scanner = readFileSync(new URL("../scan-ats-full.mjs",import.meta.url),"utf8");
  const web = readFileSync(new URL("../web/src/lib/core/scan.ts",import.meta.url),"utf8");
  const ui = readFileSync(new URL("../web/src/components/explore/filter-builder.tsx",import.meta.url),"utf8");
  assert.match(scanner,/employmentType: employmentVerdict\(job\)/);
  assert.match(scanner,/employmentType: employmentVerdict\(o\)/);
  assert.match(web,/matchesExploreQualifications\(o, filters\)/);
  assert.match(web,/matchesExploreQualifications\(\{ \.\.\.pending, url, employmentType: "unknown" \}, filters\)/);
  assert.match(ui,/United States only/);
  assert.match(ui,/Corp-to-Corp \(C2C\)/);
  assert.doesNotMatch(scanner.slice(scanner.indexOf("export function formatLiveOfferLine"),scanner.indexOf("export function parseLiveOfferLine")),/description:|resume:|answer:/);
});


test('explicit no-clearance wording is not mistaken for a positive requirement', () => {
  assert.equal(clearanceVerdict({ description: 'No security clearance is required.' }), 'not_required');
  assert.equal(clearanceVerdict({ description: 'No security clearance is required. Must have active secret clearance for the onsite role.' }), 'required');
});


test('negated or contradictory full-time language remains unverified', () => {
  for (const description of ['This is not a full-time position.', 'No permanent employment offered.',
    'Full-time employment is not available.', 'Part-time role with full-time benefits.']) {
    assert.equal(employmentVerdict({description}), 'unknown', description);
  }
});

test('sponsorship requires positive evidence and negative evidence takes priority', () => {
  assert.equal(sponsorshipVerdict({description:'We sponsor visas.'}), 'offered');
  assert.equal(sponsorshipVerdict({description:'Visa sponsorship is available.'}), 'offered');
  assert.equal(sponsorshipVerdict({description:'We do not sponsor visas.'}), 'not_offered');
  assert.equal(sponsorshipVerdict({description:'Visa sponsorship is available. Must work without sponsorship.'}), 'not_offered');
  assert.equal(sponsorshipVerdict({description:'Applicants welcome.'}), 'unknown');
});
