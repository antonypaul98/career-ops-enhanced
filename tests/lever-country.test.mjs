// Lever keeps the country in its own field. Without it, US-only dropped US roles
// shown as "Plano" or "Remote". Synthetic postings only.
import test from 'node:test';
import assert from 'node:assert/strict';
import lever from '../providers/lever.mjs';
import { matchesQualificationFilter } from '../lib/explore-qualifier.mjs';

async function read(country, location, allLocations) {
  const posting = { text: 'Platform Engineer', hostedUrl: 'https://jobs.lever.co/acme/1', categories: { location, allLocations }, country };
  const [job] = await lever.fetch({ name: 'Acme', careers_url: 'https://jobs.lever.co/acme' }, { fetchJson: async () => [posting] });
  return job;
}
const keptByUsOnly = (job) => matchesQualificationFilter(job, { us_only: true });

test('a US role whose place does not name the country is kept by US-only', async () => {
  for (const [location, all, expected] of [
    ['Plano', ['Plano'], 'Plano, United States'],
    ['Remote', undefined, 'Remote, United States'],
    ['San Jose', ['San Jose', 'London'], 'San Jose, United States; London'],
    ['Remote', ['Remote', 'Canada'], 'Remote, United States; Canada'],
    [undefined, undefined, 'United States'],
  ]) {
    const job = await read('US', location, all);
    assert.equal(job.location, expected);
    assert.equal(keptByUsOnly(job), true, expected);
  }
});

test('a foreign country is named and stays out of US-only', async () => {
  for (const [country, location, expected] of [['IN', 'Remote', 'Remote, India'], ['DE', 'Headquarters', 'Headquarters, Germany'], ['CA', 'Waterloo', 'Waterloo, Canada'], ['GE', 'Tbilisi', 'Tbilisi, Georgia']]) {
    const job = await read(country, location);
    assert.equal(job.location, expected);
    assert.equal(keptByUsOnly(job), false, expected);
  }
});

test('the country never overrules or repeats what the employer wrote', async () => {
  for (const [country, location] of [['US', 'Bengaluru'], ['US', 'Remote - Europe'], ['US', 'London'], ['US', 'Austin, TX'], ['DE', 'San Francisco'], ['NL', 'Amsterdam, Netherlands']]) {
    assert.equal((await read(country, location)).location, location);
  }
  assert.equal(keptByUsOnly(await read('US', 'Bengaluru')), false);
});

test('a missing or unreadable country changes nothing, and is not US evidence', async () => {
  for (const country of [undefined, null, '', 'ZZ', 'QQ', 'USA?', 840, {}]) {
    const job = await read(country, 'Remote');
    assert.equal(job.location, 'Remote', String(country));
    assert.equal(keptByUsOnly(job), false);
  }
});

test('a country without a primary place is not pinned on a listed place', async () => {
  assert.equal((await read('US', undefined, ['Montevideo', 'Plano'])).location, 'Montevideo; Plano');
});
