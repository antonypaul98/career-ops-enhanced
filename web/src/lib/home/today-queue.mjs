import { baseStatus } from "./awaiting.mjs";
import { canonStatus } from "../status-alias.mjs";

const LIVE_STAGES = ["OFFER", "INTERVIEW"];

/** The live stage a row is in, or null. @param {string | undefined} status */
export function liveStage(status) {
  const stage = canonStatus(baseStatus(status));
  return LIVE_STAGES.includes(stage) ? /** @type {"OFFER" | "INTERVIEW"} */ (stage) : null;
}

/**
 * Offers, then interviews: the rows with the most at stake. Newest first within
 * each. Follow-ups cover an interview only on the days a nudge is due, and never
 * an offer, so without this Today said "all caught up" to someone holding one.
 *
 * @template {{date?: string, status?: string}} T
 * @param {T[]} applications
 * @returns {T[]}
 */
export function pickLive(applications) {
  return applications
    .filter((a) => liveStage(a.status))
    .sort(
      (a, b) =>
        LIVE_STAGES.indexOf(liveStage(a.status) ?? "") - LIVE_STAGES.indexOf(liveStage(b.status) ?? "") ||
        (b.date || "").localeCompare(a.date || ""),
    );
}

/**
 * The counts in Today's headline, most urgent first; empty when nothing is
 * waiting. Every section on the page must have a part here, or the headline is
 * blank above a full list.
 *
 * @param {{offers: number, interviews: number, due: number, awaiting: number, fresh: number}} counts
 * @returns {{count: number, text: string}[]}
 */
export function headlineParts({ offers, interviews, due, awaiting, fresh }) {
  /** @param {number} n @param {string} one @param {string} many */
  const part = (n, one, many) => ({ count: n, text: n === 1 ? one : many });
  return [
    part(offers, "offer to answer", "offers to answer"),
    part(interviews, "interview in progress", "interviews in progress"),
    part(due, "follow-up due", "follow-ups due"),
    part(awaiting, "role to decide on", "roles to decide on"),
    part(fresh, "new match this week", "new matches this week"),
  ].filter((p) => p.count > 0);
}

