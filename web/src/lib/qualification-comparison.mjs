import { matchFromReport } from './qualification-match.mjs';

export function postingIdentity(report) {
  if (typeof report !== 'string') return null;

  const header = report.split(/^##[ \t]/m, 1)[0];
  const urls = [...header.matchAll(
    /\*\*URL:\*\*[ \t]*(https?:\/\/[^\s|]+)/g
  )];

  const archives = [...report.matchAll(
    /^## Job Description \(archived verbatim\)[ \t]*\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm
  )];

  if (urls.length !== 1 || archives.length !== 1) return null;

  const jd = archives[0][1].trim();

  if (!jd || /^See jds\//i.test(jd)) return null;

  return { url: urls[0][1], jd };
}

function requirementSignature(result) {
  return JSON.stringify(
    result.requirements.map(row => [
      row.requirement.normalize('NFKC')
        .trim().replace(/\s+/g, ' ').toLowerCase(),
      row.importance,
      row.match === 'na',
    ]).sort((a, b) =>
      String(a[0]).localeCompare(String(b[0]))
    )
  );
}

export function compareQualificationReports(before, after) {
  const first = postingIdentity(before);
  const second = postingIdentity(after);

  if (!first || !second ||
      first.url !== second.url || first.jd !== second.jd) {
    return null;
  }

  const oldMatch = matchFromReport(before);
  const newMatch = matchFromReport(after);

  if (!oldMatch || !newMatch ||
      requirementSignature(oldMatch) !==
      requirementSignature(newMatch)) {
    return null;
  }

  return {
    before: oldMatch.percentage,
    after: newMatch.percentage,
    improvement: Math.round(
      (newMatch.percentage - oldMatch.percentage) * 10
    ) / 10,
  };
}
