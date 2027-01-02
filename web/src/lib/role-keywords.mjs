/**
 * role-keywords.mjs — turn the target roles in the user's own profile into scan
 * keywords, so a saved scan need not run on the starter list the app ships with.
 *
 * Nothing here writes anything: the filter form shows the result and the user
 * decides whether to use it. Every keyword comes from a role the user wrote; only
 * spelling variants of the same words are added (ML / Machine Learning).
 */
import { buildTitleFilter } from "./title-keywords.mjs";
import { cleanChips } from "./clean-chips.mjs";

// A scan that asks for the level misses the same job posted without it.
const LEVEL = /^(?:senior|sr\.?|staff|principal|lead(?!\s+gen)|junior|jr\.?|mid|mid-level|entry-level|intermediate|associate)\s+/i;
const TRAILING_LEVEL = /[\s,–-]+(?:i{1,3}|iv|v|l?\d{1,2})$/i;
// For these the specialty is often written elsewhere in the title ("Software
// Engineer, Platform"), so each word is required in any order. Other roles stay
// one phrase: "product + manager" would also match "Product Marketing Manager".
const ANY_ORDER = /^(?:engineer|developer|architect|scientist|programmer)$/i;
const GENERIC = /^(?:engineer|developer|architect|scientist|programmer|manager|analyst|consultant|specialist|designer|director|associate|coordinator)$/i;

// One meaning, several spellings. The user's own comes first.
const SPELLINGS = [
  ["Machine Learning", "ML"],
  ["Artificial Intelligence", "AI"],
  ["Quality Assurance", "QA"],
  ["Full Stack", "Full-Stack", "Fullstack"],
  ["Front End", "Front-End", "Frontend"],
  ["Back End", "Back-End", "Backend"],
];
// Kept together: split, each half is too common to mean anything.
const COMPOUNDS = ["Computer Vision", "Deep Learning", "Natural Language", "Site Reliability", "Forward Deployed", "Big Data", "Business Intelligence"];
// "java" is inside "JavaScript" and "data" inside "Database".
const WHOLE_WORD = /^(?:java|data)$/i;

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Split a specialty into terms, each a list of accepted spellings. */
function terms(specialty) {
  const found = [];
  let rest = ` ${specialty} `;
  const take = (phrase, spellings) => {
    const next = rest.replace(new RegExp(`\\s${escape(phrase)}(?=\\s)`, "i"), ` \u0000${found.length}`);
    if (next === rest) return false;
    rest = next;
    found.push(spellings);
    return true;
  };
  for (const spellings of SPELLINGS) spellings.some((own) => take(own, [own, ...spellings.filter((s) => s !== own)]));
  for (const compound of COMPOUNDS) take(compound, [compound]);
  return rest.trim().split(/\s+/).filter(Boolean).map((word) => {
    if (word.startsWith("\u0000")) return found[Number(word.slice(1))];
    if (WHOLE_WORD.test(word)) return [`word:${word}`];
    return [word.replace(/^(solution|system)s$/i, "$1")];
  });
}

/** @param {string} role @returns {string[]} */
export function roleKeywords(role) {
  let text = String(role ?? "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  if (!/[\p{L}\p{N}]/u.test(text)) return [];
  text = text.replace(TRAILING_LEVEL, "");
  // The abbreviation replaces the whole title, not only the specialty.
  if (/\b(?:SRE|Site Reliability Engineer)$/i.test(text)) return ["Site Reliability", "SRE"];
  for (let next = text; LEVEL.test(next);) {
    next = next.replace(LEVEL, "");
    // "Staff Engineer" alone would become every engineering job.
    if (!next || GENERIC.test(next)) break;
    text = next;
  }

  const words = text.split(" ");
  const head = words.pop();
  if (!ANY_ORDER.test(head) || !words.length || words.some((word) => /[,&]|^(?:of|and|for)$/i.test(word))) return [text];
  // "AI/ML Engineer" is two specialties; CI/CD and I/O are one.
  const slash = words.findIndex((word) => /^[^/]{2,}\/[^/]{2,}$/.test(word) && !/^ci\/cd$/i.test(word));
  const specialties = slash < 0 ? [words.join(" ")]
    : words[slash].split("/").map((option) => words.map((word, i) => (i === slash ? option : word)).join(" "));

  return specialties.flatMap((specialty) => {
    // A single letter sits inside almost every title, and even the phrase
    // "R Developer" ends "Senior Developer".
    if (specialty.split(" ").some((word) => word.length < 2)) return [`word:${specialty} ${head}`];
    return terms(specialty)
      .reduce((lines, spellings) => lines.flatMap((line) => spellings.map((s) => [...line, s])), [[]])
      .map((line) => [...line, head].join(" + "));
  });
}

const text = (value) => (typeof value === "string" ? value.trim() : "");
const sameEntry = (a, b) => ["name", "level", "fit"].every((key) => text(a?.[key]) === text(b?.[key]));

/**
 * Roles the user set, without those left over from config/profile.example.yml:
 * the first save of a profile starts from that file, so its "AI Product Manager"
 * stays behind under a real person's name.
 *
 * @returns {{status: "ok"|"example"|"none", roles: string[], keywords: string[]}}
 */
export function profileRoleKeywords(profile, example) {
  const none = (status) => ({ status, roles: [], keywords: [] });
  const list = (value) => (Array.isArray(value) ? value : []);
  const target = profile?.target_roles;
  if (!target || typeof target !== "object") return none("none");
  const name = text(profile.candidate?.full_name);
  if (name && name === text(example?.candidate?.full_name)) return none("example");

  const shipped = list(example?.target_roles?.archetypes);
  const roles = cleanChips([
    ...list(target.primary),
    ...list(target.archetypes).filter((entry) => !shipped.some((s) => sameEntry(entry, s))).map((entry) => entry?.name),
  ]);
  const keywords = cleanChips(roles.flatMap(roleKeywords));
  return keywords.length ? { status: "ok", roles, keywords } : none("none");
}

/** True when a list is mostly the keywords the app ships with. */
export function usesStarterKeywords(positive, starter) {
  const shipped = new Set(cleanChips(starter).map((k) => k.toLowerCase()));
  const current = cleanChips(positive);
  const same = current.filter((k) => shipped.has(k.toLowerCase())).length;
  return same >= 8 && same >= current.length * 0.6;
}

/** Excluded words that would hide one of the user's own target roles. */
export function excludedRoles(negative, roles) {
  return cleanChips(negative).flatMap((word) => {
    const keeps = buildTitleFilter({ negative: [word] });
    const role = roles.find((r) => !keeps(r));
    return role ? [{ word, role }] : [];
  });
}

// From the starter list, for searches in Germany. tests/us-exclusions.test.mjs
// checks them against that block of templates/portals.example.yml.
const GERMAN = new Set([
  "werkstudent", "praktikant", "praktikum", "masterarbeit", "bachelorarbeit", "abschlussarbeit",
  "premaster", "duales studium", "ausbildung", "kundenbetreuung",
]);
// Student posts, and "join our talent pool" pages that are not an opening.
const US_START = [
  "word:Intern", "word:Interns", "Internship", "word:Co-op", "Apprenticeship",
  "Talent Community", "Talent Network", "Talent Pool", "word:General Application", "Future Opportunities",
];

/**
 * An Exclude list for a US search: without the German terms and without words that
 * hide one of the user's own roles, plus the US starting words the list lacks.
 * Every other word stays. Nothing is written; the form shows both lists of changes.
 *
 * @returns {{keywords: string[], removed: string[], added: string[]}}
 */
export function usExclusions(negative, roles = []) {
  const current = cleanChips(negative);
  const keepsRoles = (word) => !excludedRoles([word], roles).length;
  const kept = cleanChips(current
    .filter((word) => !GERMAN.has(word.toLowerCase()))
    // A bare "Java" also rejects every "JavaScript" title.
    .map((word) => (/^java$/i.test(word) ? "word:Java" : word))
    .filter(keepsRoles));
  const passes = buildTitleFilter({ negative: kept });
  const added = US_START.filter((word) => passes(word.replace(/^word:/, "")) && keepsRoles(word));
  const keywords = [...kept, ...added];
  const has = (list, word) => list.some((other) => other.toLowerCase() === word.toLowerCase());
  return {
    keywords,
    removed: current.filter((word) => !has(keywords, word)),
    added: keywords.filter((word) => !has(current, word)),
  };
}

/** The first keyword that matches a title, by the scanner's own rule. */
export function matchedKeyword(title, positive) {
  return positive.find((keyword) => text(keyword) && buildTitleFilter({ positive: [keyword] })(title));
}
