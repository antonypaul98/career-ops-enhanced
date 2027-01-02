// The personal details a user can fill in on the Config page, and where each one
// lives in config/profile.yml. Pure: the route reads and writes the file.

import { cleanChips } from "./clean-chips.mjs";

/** `roles` is one target role per line.
 * @typedef {"name"|"email"|"phone"|"location"|"linkedin"|"github"|"website"|"roles"|"usWork"|"visaNote"} DetailKey */
/** @typedef {Record<DetailKey, string>} Details */

/** @type {Partial<Record<DetailKey, [string, string]>>} */
const TEXT = {
  name: ["candidate", "full_name"],
  email: ["candidate", "email"],
  phone: ["candidate", "phone"],
  location: ["candidate", "location"],
  linkedin: ["candidate", "linkedin"],
  github: ["candidate", "github"],
  website: ["candidate", "portfolio_url"],
  visaNote: ["location", "visa_status"],
};
// An older layout keeps contact details at the top level, and résumés prefer those
// (contactSource in enhanced/resume-authority.mjs), so they are read and written there.
const FLAT = { name: "name", email: "email", phone: "phone", location: "location", linkedin: "linkedin", github: "github", website: "portfolio" };
const LABELS = { name: "Name", email: "Email", phone: "Phone", location: "Location", linkedin: "LinkedIn", github: "GitHub", website: "Website", visaNote: "Visa or permit" };
const US_WORK = ["", "yes", "later", "no"];
const US = "United States";
const MAX_ROLES = 20;

const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
const flat = (doc, key) => {
  const value = doc[FLAT[key]];
  return FLAT[key] ? text(isMap(value) ? value.url || value.display : value) : "";
};
const places = (v) => (Array.isArray(v) ? v : typeof v === "string" && v.trim() ? [v] : []);
const isUS = (v) => typeof v === "string" && /^(?:the )?(?:us|usa|united states(?: of america)?)$/i.test(v.replace(/\./g, "").trim());

const roleLines = (value) => cleanChips(value.split(/\r?\n/));
// Written by hand, the roles may also be one name, or a list right under target_roles.
const targetRoles = (doc) => {
  const primary = isMap(doc.target_roles) ? doc.target_roles.primary : doc.target_roles;
  return cleanChips(places(primary).map(text));
};

/** Kinds of role described in more detail in the file, which the form does not edit. */
export function describedRoles(profile) {
  const list = isMap(profile) ? profile.target_roles?.archetypes : null;
  const shown = new Set(isMap(profile) ? targetRoles(profile).map((role) => role.toLowerCase()) : []);
  return cleanChips(Array.isArray(list) ? list.map((entry) => text(entry?.name)) : []).filter((name) => !shown.has(name.toLowerCase()));
}

/**
 * What the profile says now; "" for anything it does not say.
 * @param {unknown} profile parsed config/profile.yml
 * @returns {Details}
 */
export function readDetails(profile) {
  const doc = isMap(profile) ? profile : {};
  const out = {};
  for (const [key, [section, field]] of Object.entries(TEXT)) out[key] = flat(doc, key) || text(doc[section]?.[field]);
  out.roles = targetRoles(doc).join("\n");
  const where = isMap(doc.location) ? doc.location : {};
  const authorized = places(where.authorized_in).some(isUS);
  if (authorized) out.usWork = places(where.sponsorship_later_in).some(isUS) ? "later" : "yes";
  else out.usWork = where.needs_sponsorship === true ? "no" : "";
  return /** @type {Details} */ (out);
}

/**
 * @param {unknown} changes untrusted JSON: only the fields the user changed
 * @returns {string | null} what to correct, or null when it can be saved
 */
export function detailsError(changes) {
  if (!isMap(changes)) return "Send the details to save.";
  const keys = Object.keys(changes);
  if (!keys.length) return "Nothing was changed.";
  for (const key of keys) {
    const value = changes[key];
    if (key === "usWork") {
      if (!US_WORK.includes(value)) return "Choose one of the listed answers for work in the United States.";
      continue;
    }
    if (key === "roles") {
      if (typeof value !== "string") return "Target roles must be text, one role per line.";
      const roles = roleLines(value);
      if (value.trim() && !roles.length) return "Target roles should be job titles, one per line.";
      if (roles.length > MAX_ROLES) return `List at most ${MAX_ROLES} target roles.`;
      if (roles.some((role) => role.length > 100 || /\p{Cc}/u.test(role))) return "Each target role must be a job title of at most 100 characters, on its own line.";
      continue;
    }
    if (!Object.hasOwn(TEXT, key)) return `Unknown detail: ${key.slice(0, 40)}.`;
    if (typeof value !== "string") return `${LABELS[key]} must be text.`;
    const v = value.trim();
    if (v.length > 200 || /\p{Cc}/u.test(v)) return `${LABELS[key]} must be one line of at most 200 characters.`;
    if (!v) continue;
    if (key === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return "Email should look like name@example.com.";
    if (key === "phone" && (v.replace(/\D/g, "").length < 7 || /[^\d\s()+.\-x#ext]/i.test(v))) return "Phone should be a number with its area code.";
    if (["linkedin", "github", "website"].includes(key) && !isLink(v)) return `${LABELS[key]} should be a web address, like ${key === "website" ? "example.com" : `${key}.com/…`}.`;
  }
  return null;
}

// "linkedin.com/in/me" and "https://…" both print as links on a résumé.
function isLink(value) {
  if (/\s/.test(value)) return false;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes(".") && !url.username;
  } catch {
    return false;
  }
}

// The older top-level `location: City` stands where the visa settings belong. Move it
// to where new profiles keep it; `out` is already a copy.
function makeRoom(out) {
  if (typeof out.location !== "string") return;
  if (out.location.trim()) out.candidate = { ...(isMap(out.candidate) ? out.candidate : {}), location: out.location };
  delete out.location;
}

/**
 * A copy of the profile with those changes. An emptied field is removed, so
 * nothing reads a blank as an answer. Everything else is left as it was.
 * @param {Record<string, unknown>} profile
 * @param {Partial<Details>} changes checked by detailsError
 */
export function applyDetails(profile, changes) {
  const out = { ...profile };
  const set = (section, values) => {
    const next = isMap(out[section]) ? { ...out[section] } : {};
    for (const [field, value] of Object.entries(values)) {
      if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete next[field];
      else next[field] = value;
    }
    if (Object.keys(next).length || isMap(out[section])) out[section] = next;
  };
  for (const [key, [section, field]] of Object.entries(TEXT)) {
    if (typeof changes[key] !== "string") continue;
    const value = changes[key].trim();
    // `location:` may also be the map of country and visa settings: never cleared here.
    const old = flat(out, key) && FLAT[key];
    if (old && value) out[old] = value;
    else {
      if (old) delete out[old];
      if (key === "visaNote") makeRoom(out);
      set(section, { [field]: value });
    }
  }
  if (typeof changes.roles === "string") set("target_roles", { primary: roleLines(changes.roles) });
  if (changes.usWork !== undefined) {
    makeRoom(out);
    const where = isMap(out.location) ? out.location : {};
    const elsewhere = places(where.authorized_in).filter((p) => !isUS(p));
    const laterElsewhere = places(where.sponsorship_later_in).filter((p) => !isUS(p));
    const now = changes.usWork === "yes" || changes.usWork === "later";
    const later = changes.usWork === "later";
    // needs_sponsorship speaks for every country outside authorized_in, so an answer
    // about the US must not change what someone authorized elsewhere wrote.
    let needs = where.needs_sponsorship;
    if (later || changes.usWork === "no") needs = true;
    else if (!elsewhere.length) needs = changes.usWork === "yes" ? false : undefined;
    set("location", {
      authorized_in: now ? [...elsewhere, US] : elsewhere,
      sponsorship_later_in: later ? [...laterElsewhere, US] : laterElsewhere,
      needs_sponsorship: needs,
    });
  }
  return out;
}
