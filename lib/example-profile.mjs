/**
 * example-profile.mjs — tell the user's own profile apart from the example person
 * in config/profile.example.yml.
 *
 * The dashboard used to start a new profile from that file, so Jane Smith's phone,
 * links, career story, pay range and "No sponsorship needed" stayed behind under the
 * user's name, in a file every mode trusts as the user's own word.
 *
 * web/src/lib/example-profile.mjs is a byte-for-byte copy (tests/example-profile.test.mjs).
 * Pure: callers read and write the files.
 */

// The only sections of the example that describe the app, not a person. A section
// added to the example later counts as personal until it is listed here.
const SETTINGS = ["language", "spend_tier", "cv"];
// Inside a personal section, but only a display choice.
const DISPLAY_ONLY = new Set(["candidate.photo_style"]);
// Nobody else shares these. Everything else ("United States", "USD") could be true of
// the user too, so it is reported only beside at least one of these.
const SURE = /^(?:candidate\.(?:full_name|email|phone|linkedin|portfolio_url|github|twitter)|narrative\.(?:headline|exit_story|proof_points)|cover_letter\.(?:primary_domain|language_learning))$/;

const LABELS = {
  "candidate.full_name": "Name",
  "candidate.email": "Email",
  "candidate.phone": "Phone",
  "candidate.location": "Location",
  "candidate.linkedin": "LinkedIn",
  "candidate.portfolio_url": "Website",
  "candidate.github": "GitHub",
  "candidate.twitter": "X / Twitter",
  "target_roles.primary": "Target role",
  "target_roles.archetypes": "Type of role",
  "narrative.headline": "Headline",
  "narrative.exit_story": "Career story",
  "narrative.superpowers": "Strength",
  "narrative.proof_points": "Achievement",
  "compensation.target_range": "Target pay",
  "compensation.currency": "Currency",
  "compensation.minimum": "Lowest pay",
  "compensation.location_flexibility": "Remote or on-site",
  "location.country": "Country",
  "location.city": "City",
  "location.timezone": "Time zone",
  "location.visa_status": "Visa status",
  "location.authorized_in": "Authorized to work in",
  "location.needs_sponsorship": "Needs sponsorship",
  "cover_letter.notice_period_days": "Notice period (days)",
  "cover_letter.primary_domain": "Field of work",
  "cover_letter.language_learning": "Language being learned",
};

const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function show(value) {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (!isMap(value)) return String(value);
  const extra = value.hero_metric || value.level || value.current_level;
  const name = value.name || value.language || Object.values(value)[0];
  return extra ? `${name} (${extra})` : String(name);
}

/** What a new profile may take from the example: app settings, never the person. */
export function starterProfile(example) {
  return Object.fromEntries(Object.entries(isMap(example) ? example : {}).filter(([key]) => SETTINGS.includes(key)));
}

/** Visit each value of `profile` that still equals the example's. */
function visit(profile, example, path, found) {
  for (const [key, theirs] of Object.entries(isMap(example) ? example : {})) {
    const at = path ? `${path}.${key}` : key;
    if ((!path && SETTINGS.includes(key)) || DISPLAY_ONLY.has(at) || !isMap(profile)) continue;
    const mine = profile[key];
    if (isMap(theirs)) visit(mine, theirs, at, found);
    else if (Array.isArray(theirs)) {
      for (const item of Array.isArray(mine) ? mine : []) if (theirs.some((t) => same(t, item))) found.push([at, item]);
    } else if (theirs !== "" && theirs != null && mine === theirs) found.push([at, mine]);
  }
  return found;
}

/**
 * Values in the user's profile that are still the example person's.
 *
 * @param {unknown} profile parsed config/profile.yml
 * @param {unknown} example parsed config/profile.example.yml
 * @returns {{id: string, path: string, label: string, value: string, sure: boolean}[]}
 *   empty unless at least one value can only be the example person's.
 */
export function exampleLeftovers(profile, example) {
  const found = visit(profile, example, "", []).map(([path, value]) => ({
    id: `${path}=${JSON.stringify(value)}`,
    path,
    label: LABELS[path] ?? path,
    value: show(value),
    sure: SURE.test(path),
  }));
  return found.some((entry) => entry.sure) ? found : [];
}

/**
 * A copy of the profile without those values. Nothing is put in their place: an
 * unknown visa status is safer than the example person's.
 *
 * @param {unknown} profile @param {unknown} example
 * @param {Iterable<string>} [ids] only these (default: all of them)
 */
export function withoutExample(profile, example, ids) {
  const wanted = ids && new Set(ids);
  const drop = new Set(exampleLeftovers(profile, example).filter((e) => !wanted || wanted.has(e.id)).map((e) => e.id));
  const clean = (node, path) => {
    const out = {};
    for (const [key, value] of Object.entries(node)) {
      const at = path ? `${path}.${key}` : key;
      const gone = (v) => drop.has(`${at}=${JSON.stringify(v)}`);
      let kept = value;
      if (isMap(value)) kept = clean(value, at);
      else if (Array.isArray(value)) kept = value.filter((v) => !gone(v));
      else if (gone(value)) continue;
      // Leave no empty shell behind, but keep one the user wrote.
      const size = (v) => (Array.isArray(v) ? v.length : Object.keys(v).length);
      if (kept && typeof kept === "object" && !size(kept) && size(value)) continue;
      out[key] = kept;
    }
    return out;
  };
  return isMap(profile) && drop.size ? clean(profile, "") : profile;
}
