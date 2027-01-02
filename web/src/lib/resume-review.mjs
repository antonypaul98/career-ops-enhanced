// Plain-language gaps in the facts a résumé can be built from. Pure: it reports
// what is missing and never suggests content to fill it with.
/**
 * @param {{id: string, section: string, text: string, heading: boolean, parentId?: string}[]} items
 * @param {{email?: unknown, linkedin?: unknown, full_name?: unknown} | null | undefined} candidate profile.yml `candidate`
 * @returns {string[]}
 */
export function resumeGaps(items, candidate) {
  const gaps = [];
  const has = (section) => items.some((item) => item.section === section);
  const filled = (value) => (typeof value === "string" ? value.trim() !== "" : Boolean(value));
  const jobs = items.filter((item) => item.section === "experiences" && item.heading);
  if (!jobs.length) gaps.push("No work experience yet.");
  for (const job of jobs) {
    if (!items.some((item) => item.parentId === job.id)) gaps.push(`No details under “${job.text}”. Add what was built, fixed or supported.`);
  }
  if (!has("skills")) gaps.push("No skills section. Job matching can't credit a skill that isn't listed.");
  if (!has("education")) gaps.push("No education section.");
  if (!filled(candidate?.full_name)) gaps.push("No name yet. Add it under Your details on the Config page.");
  if (!filled(candidate?.email)) gaps.push("No email address yet. Add it under Your details on the Config page.");
  if (!filled(candidate?.linkedin)) gaps.push("No LinkedIn link yet. Add it under Your details on the Config page.");
  return gaps;
}

/** Ids to send for approval: a chosen detail always brings the job it belongs to. */
export function approvalIds(items, chosen) {
  const ids = new Set(items.filter((item) => chosen.has(item.id)).map((item) => item.id));
  for (const item of items) if (ids.has(item.id) && item.parentId) ids.add(item.parentId);
  return [...ids];
}
