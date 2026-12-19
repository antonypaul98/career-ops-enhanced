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

// An acknowledgement is not an experience claim. When confidentiality is
// mentioned, require a separate description of the work, not a promise to
// supply details later. Confirmation remains mandatory; this is not a fact checker.
function isNonEvidence(experience) {
  const text = experience.normalize('NFKC').replace(/[‘’]/g, "'").toLowerCase()
    .replace(/\b(i|we)'ve\b/g, '$1 have');
  const clauses = text.split(/[.!?;]+|\s+(?:but|however|although|though)\s+/)
    .map(clause => clause.replace(/^[,\s]+|[,\s]+$/g, ''))
    .filter(Boolean);
  const deniesExperience = /^(?:(?:i|we)\s+)?(?:(?:have|had)\s+)?(?:absolutely\s+)?(?:(?:no|zero|(?:do not|don't|did not|didn't) have(?: any)?)\s+(?:(?:direct|relevant|prior|professional|hands[- ]on|practical|actual|real|paid|work)\s+)*experience|(?:never|(?:have|has|had|did)\s+not|(?:haven|hasn|hadn|didn)'t)\s+(?:\w+ly\s+)?(?:worked|work|use[ds]?|handled?|built|build|done|do|practi[cs]ed?|implemented?|used))\b/;
  if (clauses.some(clause => deniesExperience.test(clause))) return true;
  const privacy = /\b(?:nda|non[- ]disclosure|confidential(?:ity)?|(?:cannot|can't) provide (?:any )?(?:details|information)|cannot (?:share|disclose|discuss)|can't (?:share|disclose|discuss)|not allowed to (?:share|disclose|discuss)|(?:private|proprietary|sensitive) (?:details|information))\b/;
  if (!privacy.test(text)) return false;

  // Do not take action verbs out of the confidentiality clause itself:
  // "I worked under an NDA" still does not say what the person did.
  const specificWork = /^(?:(?:i|we)\s+(?:(?:have|had)\s+)?)?(?:built|created|developed|implemented|designed|wrote|tested|automated|maintained|operated|monitored|configured|deployed|managed|fixed|resolved|led|reviewed|documented|supported|analyzed|analysed|used|ran|migrated|troubleshot|integrated|trained)\s+\S+\s+\S+/;
  return !clauses.some(clause => !privacy.test(clause) && specificWork.test(clause));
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
  ].includes(normalized) || isNonEvidence(experience)) {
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
