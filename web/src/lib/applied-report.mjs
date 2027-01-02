// An application the user sent themselves on the employer's own site.
//
// A bare "set status to Applied" is refused by /api/status: software (the
// assistant, a worker, a stray click) must not be able to claim a submission.
// But the person who pressed Submit is the one who knows, and had no way to say
// so. This is that way: what they saw, and on which day, written into the
// tracker as their own report. It is never presented as verified evidence; that
// stays with the reviewed lifecycle workflow (docs/C13_APPLICATION_LIFECYCLE.md).

/** What the user saw that tells them the application arrived. */
export const APPLIED_PROOFS = Object.freeze({
  page: "The employer's site showed that it was received",
  email: "I got a confirmation email",
});

const PROOF_NOTE = { page: "confirmation page seen", email: "confirmation email received" };

// The wording is read back by the core: followup-cadence.mjs takes the date
// after "Applied" in Notes as the day the application was really sent.
const NOTE_RE = /Applied \d{4}-\d{2}-\d{2} \(self-reported: [^()|;]*\)/;

/** @param {unknown} value @returns {value is string} */
function isCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Check a user's report and word its tracker note.
 *
 * @param {unknown} report  `{on, proof}` from the request body
 * @param {string} today    local YYYY-MM-DD
 * @returns {{ok: true, on: string, note: string} | {ok: false, error: string}}
 */
export function readAppliedReport(report, today) {
  const { on, proof } = /** @type {{on?: unknown, proof?: unknown}} */ (
    report && typeof report === "object" ? report : {}
  );
  if (!isCalendarDate(on)) return { ok: false, error: "Choose the day you sent the application." };
  if (on > today) return { ok: false, error: "The day you sent the application cannot be in the future." };
  if (proof !== "page" && proof !== "email") {
    return { ok: false, error: "Say how you know the application was received." };
  }
  return { ok: true, on, note: `Applied ${on} (self-reported: ${PROOF_NOTE[proof]})` };
}

/**
 * An earlier report in the same Notes cell. The first "applied" date wins when
 * the core reads Notes, so a correction has to replace it, not follow it.
 *
 * @param {unknown} notes
 * @returns {string | null}
 */
export function previousAppliedNote(notes) {
  return NOTE_RE.exec(String(notes ?? ""))?.[0] ?? null;
}
