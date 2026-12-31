// _config-utils.mjs — shared config-parsing helpers for provider plugins.
// Files prefixed with _ are never loaded as providers by scan.mjs (see
// _registry.mjs).

/**
 * Clamp a runtime integer into [min, max], falling back to `def` for NaN, so
 * a stray portals.yml value can't produce an empty (e.g. size=0) or
 * pathological query.
 * @param {unknown} val
 * @param {number} def
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function intInRange(val, def, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

/**
 * Project a posting's own structured employment type, or nothing. Spread the
 * result into a job so the field is absent, not empty, when the ATS omits it.
 * Pass only per-posting ATS fields: facets, salary text and benefits copy are
 * not evidence about a particular role.
 * @param {...unknown} candidates first non-blank string wins
 * @returns {{ employmentType?: string }}
 */
export function explicitEmploymentType(...candidates) {
  const value = candidates.find(c => typeof c === 'string' && c.trim());
  return typeof value === 'string' ? { employmentType: value.trim().slice(0, 100) } : {};
}
