/**
 * same-opening.mjs — one opening that an employer lists on two hiring systems.
 *
 * Some employers publish the same job on, say, Workday and SmartRecruiters. The links
 * differ, so link-based dedup shows it twice. Two offers are treated as one opening only
 * when employer, title and every US city + state agree AND they come from different
 * sources: one board listing a title twice usually means two requisitions. Anything
 * that cannot be read with certainty is kept.
 *
 * web/src/lib/same-opening.mjs is a byte-for-byte copy (tests/same-opening.test.mjs).
 */

const STATES = { alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY', 'district of columbia': 'DC' };
const CODES = new Set(Object.values(STATES));
const COUNTRY = new Set(['us', 'usa', 'united states', 'united states of america']);

// "+" and "#" stay: C, C++ and C# are different jobs.
const words = (value) => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();
const employer = (value) => words(value).replace(/(?: (?:inc|llc|ltd|corp|corporation|co|company))+$/, '');

// "Austin, TX, United States", "US-TX-Austin" and "Austin, Texas" are all "austin|TX".
function placeKey(place) {
  const parts = place.replace(/\bD\.\s?C\./g, 'DC').replace(/\b(?:hybrid|on-?site)\b/gi, ' ')
    .split(/[,()-]/).map((part) => part.replace(/\b\d{5}\b/g, ' ').trim()).filter(Boolean)
    // "Austin TX", with no comma.
    .flatMap((part) => { const m = part.match(/^(.+)\s([A-Z]{2})$/); return m && CODES.has(m[2]) ? [m[1], m[2]] : [part]; })
    .filter((part) => !COUNTRY.has(words(part.replace(/\./g, ''))));
  // A code is surer than a name: in "US-NY-New York" the name is the city.
  let at = parts.findLastIndex((part) => CODES.has(part));
  if (at === -1) at = parts.findLastIndex((part) => STATES[words(part)]);
  if (at === -1) return null;
  const state = CODES.has(parts[at]) ? parts[at] : STATES[words(parts[at])];
  const city = words(parts.filter((_, i) => i !== at).join(' ')).replace(/^new york city$/, 'new york').replace(/^st /, 'saint ');
  return city ? `${city}|${state}` : null;
}

/** @returns {string|null} null when the employer, title or any listed place is unclear. */
export function openingKey({ company, title, location } = {}) {
  const who = employer(company), role = words(title);
  const text = typeof location === 'string' ? location : '';
  // A remote and an office version of a job are not the same choice for the user.
  const remote = /\bremote\b/i.test(text);
  const places = text.replace(/[,\s-]*\bremote\b[,\s-]*/gi, ' ; ').split(/[;|/•·\n]|\sor\s/i)
    .map((place) => place.trim()).filter((place) => /\p{L}/u.test(place) && !/^(?:hybrid|on-?site)$/i.test(place)).map(placeKey);
  if (!who || !role || !places.length || places.includes(null)) return null;
  return [who, role, [...new Set(places)].sort().join('+'), remote ? 'remote' : ''].join('::');
}

/**
 * Remembers which source showed an opening first. `isCopy` is true for the same opening
 * from any other source, and otherwise records the offer.
 */
export function createCopyCheck() {
  const firstSource = new Map();
  return function isCopy(offer, source = offer?.source) {
    const key = openingKey(offer);
    if (!key || !source) return false;
    if (!firstSource.has(key)) firstSource.set(key, source);
    return firstSource.get(key) !== source;
  };
}
