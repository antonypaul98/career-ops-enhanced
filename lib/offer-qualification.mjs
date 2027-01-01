// Core copy of web/src/lib/explore-qualifier.mjs: the web bundle cannot import core
// modules and the core cannot depend on web/. tests/scheduled-scan-qualification.test.mjs
// fails when the two drift apart.
// Country and candidate-selected filtering for Explore; kept inside web/
// because Next's Turbopack is intentionally rooted at web/ on Windows.
// The root CLI owns classification of jobs; UI never downgrades its evidence.
const STATES = [
  "alabama","alaska","arizona","arkansas","california","colorado","connecticut","delaware",
  "florida","hawaii","idaho","illinois","indiana","iowa","kansas","kentucky","louisiana",
  "maine","maryland","massachusetts","michigan","minnesota","mississippi","missouri",
  "montana","nebraska","nevada","new hampshire","new jersey","new mexico","new york",
  "north carolina","north dakota","ohio","oklahoma","oregon","pennsylvania",
  "rhode island","south carolina","south dakota","tennessee","texas","utah","vermont",
  "virginia","washington","west virginia","wisconsin","wyoming","district of columbia",
];
const CODES = "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" ");
const NON_US = /\b(?:canada|united kingdom|england|scotland|wales|ireland|india|germany|france|spain|italy|portugal|netherlands|poland|sweden|norway|denmark|finland|switzerland|austria|belgium|ukraine|romania|brazil|mexico|colombia|argentina|australia|new zealand|singapore|japan|china|pakistan|philippines|south africa|costa rica|united arab emirates|uae|vietnam|malaysia|indonesia|nigeria|kenya|israel|turkey|türkiye|europe|emea|apac|latam)\b|\bU\.?K\.?\b|,\s*GB\b/i;
// Boards often print a city alone. Only names that plainly mean the US city are
// listed: San Jose, Portland, Cambridge or Birmingham stay "unknown" on their own.
const US_CITY_RE = /\b(?:san francisco|bay area|silicon valley|palo alto|mountain view|menlo park|sunnyvale|redwood city|san mateo|cupertino|los angeles|santa monica|culver city|el segundo|san diego|sacramento|seattle|bellevue|redmond|nyc|brooklyn|manhattan|jersey city|boston|chicago|austin|dallas|houston|denver|boulder|atlanta|miami|tampa|orlando|philadelphia|pittsburgh|phoenix|scottsdale|salt lake city|las vegas|minneapolis|detroit|ann arbor|nashville|raleigh|charlotte|baltimore|indianapolis|cincinnati|cleveland|milwaukee|kansas city|st\.? louis|washington,?\s+d\.?c)\b|,\s*washington\b/i;
// A two-letter ending can be a country or province: "Bengaluru, IN" is not Indiana,
// "Berlin, DE" is not Delaware, "Toronto, CA" is not California.
const FOREIGN_CITY_RE = /(?<!\p{L})(?:bengaluru|bangalore|hyderabad|mumbai|pune|chennai|gurgaon|gurugram|noida|new delhi|kolkata|ahmedabad|toronto|montr[eé]al|ottawa|calgary|munich|münchen|frankfurt|cologne|stuttgart|d[uü]sseldorf|z[uü]rich|barcelona|stockholm|copenhagen|helsinki|budapest|bucharest|krak[oó]w|tel aviv|bogot[aá]|medell[ií]n|buenos aires|s[aã]o paulo|sydney|tokyo|seoul|shanghai|beijing|shenzhen|hong kong|taipei|bangkok|jakarta|kuala lumpur|dubai|nairobi)(?!\p{L})/iu;
const CANADA_RE = /,\s*(?:ON|BC|AB|QC|MB|SK|NS|NB)\b/;
// Real US towns share these names (Paris, TX; Dublin, OH; Vancouver, WA), so a US
// state after the name wins, except the code of the city's own country.
const TWIN_CITY_RE = /(?<!\p{L})(london|paris|dublin|berlin|hamburg|vancouver|amsterdam|madrid|lisbon|warsaw|milan|vienna|brussels|delhi)(?!\p{L})(?:,?\s+([\p{L} ]+))?/giu;
const TWIN_OWN_CODE = { berlin: "DE", hamburg: "DE", vancouver: "CA", delhi: "IN" };
const COUNTRY_US = /\b(?:united states(?: of america)?|u\.?s\.?a\.?|u\.?s\.?)\b/i;
const STATES_RE = new RegExp("\\b(?:"+STATES.filter(s=>s!=="washington").filter(s=>s!=="georgia").join("|").replaceAll(" ","\\s+")+")\\b","i");
const STATE_CODES_RE = new RegExp(",\\s*(?:"+CODES.join("|")+")(?![A-Za-z])(?:\\b|$)","i");

const STATE_START_RE = new RegExp("^(?:"+STATES.join("|").replaceAll(" ","\\s+")+")\\b","i");

function namesForeignCity(place) {
  if (FOREIGN_CITY_RE.test(place) || CANADA_RE.test(place)) return true;
  return [...place.matchAll(TWIN_CITY_RE)].some(([, city, next = ""]) => {
    const code = next.trim().toUpperCase();
    return !STATE_START_RE.test(next) && (!CODES.includes(code) || TWIN_OWN_CODE[city.toLowerCase()] === code);
  });
}

// "US hours", "non-US" and "outside the US" name the country but not as a place to
// work. They only matter beside a foreign place: "Pune, India | US time zones".
const US_NOT_A_PLACE_RE = /\b(?:non|not|outside|except|excluding|hours?|time\s*zones?|shifts?|overlap|customers?|clients?)\b/i;
// "New Mexico" is a US state, not Mexico (same exception as scan.mjs).
const namesForeignCountry = (text) => NON_US.test(text.replace(/\bnew\s+mexico\b/gi, ""));

const isBareForeignCountry = (part = "") => NON_US.test(part) && !/\p{L}/u.test(part.replace(NON_US, ""));
const CODE_OF_COUNTRY = { IN: /\bindia\b/i, DE: /\bgermany\b/i, CO: /\bcolombia\b/i, AR: /\bargentina\b/i, IL: /\bisrael\b/i, ID: /\bindonesia\b/i };

// Whether a part of a list that also names a foreign country can still prove a US
// place. Boards print one office as two parts, "Boston · United Kingdom" or
// "Kochi, IN · India", so a bare city or an ambiguous code there proves nothing.
function standsAlone(part, next, whole) {
  if (US_NOT_A_PLACE_RE.test(part)) return false;
  if (COUNTRY_US.test(part) || STATES_RE.test(part)) return true;
  const code = part.match(/,\s*([A-Z]{2})\s*$/)?.[1];
  if (CODE_OF_COUNTRY[code]?.test(whole)) return false;
  return !isBareForeignCountry(next) || Boolean(code && !(code === "CA" && /canada/i.test(next)));
}

// Codes that are also states or provinces of the named country: "Perth, WA, Australia".
const LOCAL_CODES = [[/\baustralia\b/i, "WA"], [/\bbrazil\b/i, "AL MA MS MT PA SC"], [/\bindia\b/i, "AR GA IN MN OR TN"],
  [/\bitaly\b/i, "AL AR CA CO MI MN MO MS MT NE PA SC VA"], [/\bcanada\b/i, "CA"], [/\bireland\b/i, "CO"]];
// A list item that is the country itself. "supporting US" or "US payroll" is not.
const US_ITEM_RE = /^\W*(?:(?:remote|hybrid|on-?site|home)\W+(?:in\W+)?)?(?:the\s+)?(?:united states(?: of america)?|u\.?s\.?a\.?|u\.?s\.?)\W*(?:remote|hybrid|only)?\W*$/i;

// "New York, NY, London, UK" and "United States, Canada" list places with commas only.
// True when one of them is plainly a US place. A foreign country owns the words before
// it, so "Boston, Lincolnshire, UK" and "Austin, Manitoba, Canada" prove nothing: a
// bare US name counts only when a known foreign city separates it from the country.
function commaListNamesUs(list) {
  if (US_NOT_A_PLACE_RE.test(list)) return false;
  const localCodes = LOCAL_CODES.flatMap(([country, codes]) => country.test(list) ? codes.split(" ") : []);
  const items = list.split(",").map((item) => item.trim()).filter(Boolean);
  const groups = [{ items: [], country: "" }];
  for (const item of items) {
    // ", GB" is only read as a country after its comma.
    const country = `, ${item}`;
    if (!namesForeignCountry(country)) { groups.at(-1).items.push(item); continue; }
    groups.at(-1).country = country;
    groups.push({ items: [], country: "" });
  }
  return groups.some((group) => group.items.some((item, i) => {
    if (US_ITEM_RE.test(item)) return true;
    const later = group.items.slice(i + 1);
    // The last item before a bare country is that country's own city or region.
    if (isBareForeignCountry(group.country) && !later.length) return false;
    if (i > 0 && CODES.includes(item)) return !localCodes.includes(item) && !namesForeignCity(group.items[i - 1] + ", " + item);
    if (!STATES_RE.test(item) && !US_CITY_RE.test(item)) return false;
    return !isBareForeignCountry(group.country) || later.some(namesForeignCity);
  }));
}

// One place from a list such as "San Francisco, CA | London".
function placeVerdict(place) {
  if (namesForeignCountry(place)) return commaListNamesUs(place) ? "us" : "non_us";
  const named = COUNTRY_US.test(place) || STATES_RE.test(place) || US_CITY_RE.test(place) ||
    /\bWashington\s+State\b/i.test(place) || /\b(?:Atlanta|Savannah),?\s+Georgia\b/i.test(place);
  if (named) return "us";
  if (namesForeignCity(place)) return "non_us";
  return STATE_CODES_RE.test(place) ? "us" : "unknown";
}

// Workday prints "2 Locations" when a role is open in several places, while the
// link still names the main one: /job/Reston-VA/Engineer_R1. Some boards give no
// place at all and the scanner copies that part of the link, without its comma.
const LOCATION_COUNT_RE = /^\d+\s+locations?$/i;
function workdayLinkPlace(url) {
  let parsed;
  try { parsed = new URL(url); } catch { return ""; }
  if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".myworkdayjobs.com")) return "";
  const parts = parsed.pathname.split("/").filter(Boolean);
  const at = parts.lastIndexOf("job");
  // /job/{title}_{id} names no place; a place is always followed by the title.
  if (at === -1 || parts.length - at < 3) return "";
  let place = parts[at + 1];
  try { place = decodeURIComponent(place); } catch { /* keep the raw text */ }
  return place.replace(/[-_+\s]+/g, " ").trim();
}
function withStateComma(place) {
  const [, name, code] = place.match(/^(.*\p{L}) ([A-Z]{2})$/u) || [];
  // "Remote IN" can be India and "Waterloo ON CA" is Canada, so neither is proof.
  return CODES.includes(code) && !/\b(?:remote|hybrid|home|virtual|site)$/i.test(name) && !/ (?:ON|BC|AB|QC|MB|SK|NS|NB)$/.test(name) ? `${name}, ${code}` : place;
}

// "Anywhere in the US", "Anywhere (USA)" and "United States - Anywhere" limit the role
// to the US. "Anywhere, US hours" does not.
const ANYWHERE_IN_US_RE = /\banywhere(?:\s+(?:in|within|across|throughout)\s+|\s*[,(–-]\s*)(?:the\s+)?(?=(?:(?:continental|contiguous)\s+)?(?:united states|u\.?s\.?a?\b)(?!\.?[\s-]*(?:hours?|time|shifts?|overlap|customers?|clients?|based)))/gi;
const US_ANYWHERE_RE = /\b(united states|u\.?s\.?a?\.?)\s*[(–-]\s*anywhere\b(?!\s+(?:in|within|across|else))/gi;

export function usLocationVerdict(location, url = "") {
  let s = typeof location === "string" ? location.trim() : "";
  const linkPlace = workdayLinkPlace(url);
  // The link only fills a gap. It never overrules a place the board states.
  if (linkPlace && (!s || LOCATION_COUNT_RE.test(s) || s.replace(/\s+/g, " ") === linkPlace)) s = withStateComma(linkPlace);
  if (!s) return "unknown";
  // "Anywhere in the US" and "Global HQ - Atlanta, GA" are US places, not regions.
  s = s.replace(ANYWHERE_IN_US_RE, "").replace(US_ANYWHERE_RE, "$1").replace(/\bglobal\s+(?:hq|headquarters|head\s+office)\b/gi, "HQ");
  // A region or "anywhere" is not a US opening, even if US is listed beside it.
  if (/\b(?:worldwide|global|anywhere|international|europe|emea|apac|latam)\b/i.test(s)) return "non_us";
  let places = s.split(/[;|/•·\n]|\s(?:or|and)\s|\s&\s/i);
  if (namesForeignCountry(s)) places = places.filter((place, i) => isBareForeignCountry(place) || standsAlone(place, places[i + 1], s));
  places = places.map(placeVerdict);
  // A role open in a US place is a US role even when a foreign office is listed too,
  // whether that office prints its country ("London, UK") or not ("London").
  if (places.includes("us")) return "us";
  if (places.includes("non_us")) return "non_us";
  // Remote without an explicit US country/state is NOT US evidence.
  return "unknown";
}


export function matchesExploreQualifications(offer, filters) {
  if (filters.usOnly && usLocationVerdict(offer.location, offer.url) !== "us") return false;
  // No absence-as-proof: jobs without an explicit no-clearance statement or
  // explicit employer sponsorship offer remain ineligible for these strict filters.
  if (filters.requireSponsorship && offer.sponsorship !== "offered") return false;
  if (filters.noClearance && offer.clearance !== "not_required") return false;
  const kinds = filters.employmentTypes;
  if (Array.isArray(kinds) && kinds.length > 0) {
    // Never upgrade an unclassified/legacy offer to C2C or full-time.
    if (!kinds.includes(offer.employmentType || "unknown")) return false;
  }
  return true;
}
