import { createHash } from 'node:crypto';
import { matchFromReport } from './qualification-match.mjs';

export function reportDigest(report) {
  return createHash('sha256').update(report).digest('hex');
}

function clean(value, max) {
  if (typeof value !== 'string' || value.length > max) return null;
  if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(value)) return null;
  return value.trim().replace(/\s+/g, ' ') || null;
}

export function prepareQualificationEvidence(body, report, id) {
  const reject = error => ({ ok: false, error });

  if (!body || typeof body !== 'object' || body.confirm !== true) {
    return reject('Explicit confirmation is required.');
  }

  if (!/^\d{1,9}$/.test(id) || typeof report !== 'string') {
    return reject('Invalid report.');
  }

  if (body.reportDigest !== reportDigest(report)) {
    return reject('Report changed. Reload before confirming.');
  }

  const match = matchFromReport(report);

  if (!match || !match.gaps.some(
    gap => gap.requirement === body.requirement
  )) {
    return reject('Requirement is not an identified gap.');
  }

  if (!['professional', 'project'].includes(body.level)) {
    return reject('Only actual experience can be saved as experience.');
  }

  const context = clean(body.context, 200);
  const duration = clean(body.duration, 100);
  const experience = clean(body.experience, 2000);

  if (!context || !duration || !experience) {
    return reject('Company or project, duration and experience are required.');
  }

  const normalized = experience.toLowerCase()
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ').trim();

  if ([
    'confidential', 'its confidential',
    'it is confidential', 'nda', 'under nda',
    'cannot disclose', 'cant disclose',
    'cannot share', 'cant share',
    'private', 'secret', 'na', 'unknown',
    'not sure', 'none', 'test'
  ].includes(normalized)) {
    return reject(
      'Describe your actual responsibilities without confidential details.'
    );
  }

  return {
    ok: true,
    options: {
      kind: body.level === 'professional' ? 'experience' : 'project',
      claim: experience,
      context: `${body.level}: ${context}; duration: ${duration}`,
      resumeScope: 'contextual_claim',
      source: `qualification-review:report-${id}`,
      quote: `${experience}; ${context}; ${duration}`,
      status: 'user_confirmed',
    },
  };
}
