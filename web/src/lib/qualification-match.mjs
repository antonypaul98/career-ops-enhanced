import * as yaml from 'js-yaml';

const credits = {
  strong: 1,
  partial: 0.5,
  missing: 0,
};

const priorities = [
  'critical', 'high', 'meaningful',
  'preferred', 'low_signal',
];

export function qualificationMatch(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;

  const seen = new Set();
  const valid = [];

  for (const row of rows) {
    if (!row || typeof row.requirement !== 'string'
        || !row.requirement.trim()
        || !priorities.includes(row.importance)
        || !['strong', 'partial', 'missing', 'na'].includes(row.match)) {
      return null;
    }

    const key = row.requirement.trim()
      .replace(/\s+/g, ' ').toLowerCase();

    if (seen.has(key)) return null;
    seen.add(key);

    valid.push(row);
  }

  const applicable = valid.filter(row => row.match !== 'na');
  if (!applicable.length) return null;

  const earned = applicable.reduce(
    (sum, row) => sum + credits[row.match], 0
  );

  const percentage = Math.round(
    1000 * earned / applicable.length
  ) / 10;

  const gaps = applicable
    .filter(row => row.match !== 'strong')
    .sort((a, b) =>
      priorities.indexOf(a.importance)
      - priorities.indexOf(b.importance)
    );

  return {
    percentage,
    requirements: valid.map(({ requirement, importance, match }) =>
      ({ requirement, importance, match })),
    total: applicable.length,
    matched: applicable.filter(r => r.match === 'strong').length,
    partial: applicable.filter(r => r.match === 'partial').length,
    missing: applicable.filter(r => r.match === 'missing').length,
    gaps,
  };
}

export function matchFromReport(report) {
  if (typeof report !== 'string'
      || report.length > 1000000) return null;

  const block = report.match(
    /^## Machine Summary[ \t]*\r?\n+```ya?ml[ \t]*\r?\n([\s\S]*?)\r?\n```/m
  );

  if (!block) return null;

  try {
    const summary = yaml.load(block[1]);
    return qualificationMatch(summary?.requirement_importance);
  } catch {
    return null;
  }
}
