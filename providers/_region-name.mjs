// @ts-check
// ISO country code → the English name people write in portals.yml. Left as a
// code, "Bengaluru, KA, IN" reads as Indiana and "Berlin, DE" as Delaware to a
// filter looking for US states. Anything else is returned unchanged.
const REGION_NAMES = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });

/** @param {string} value */
export function countryName(value) {
  if (!/^[a-z]{2}$/i.test(value)) return value;
  try { return REGION_NAMES.of(value.toUpperCase()) || value; } catch { return value; }
}
