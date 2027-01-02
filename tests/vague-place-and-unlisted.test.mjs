// A role whose board prints "Hybrid", "Multiple Locations" or nothing is placed by its
// Greenhouse office, and an Ashby role marked as not listed is not offered.
// Synthetic boards only.
import { pass, fail, ROOT } from './helpers.mjs';
import { join } from 'path';
import { pathToFileURL } from 'url';

console.log('\nScan — vague Greenhouse places and unlisted Ashby roles');

const load = (file) => import(pathToFileURL(join(ROOT, file)).href);
const check = (ok, label, got) => (ok ? pass(label) : fail(`${label}: ${JSON.stringify(got)}`));

const greenhouse = (await load('providers/greenhouse.mjs')).default;
const ashby = (await load('providers/ashby.mjs')).default;
const { usLocationVerdict } = await load('lib/offer-qualification.mjs');

const SAN_JOSE = { id: 1, name: 'HQ', location: 'San Jose, CA, United States' };
const LONDON = { id: 2, name: 'London', location: 'London, United Kingdom' };
const entry = { name: 'Acme', careers_url: 'https://job-boards.greenhouse.io/acme' };

async function scan(jobs, offices) {
  const requested = [];
  const rows = await greenhouse.fetch(entry, {
    fetchJson: async (url) => {
      requested.push(url);
      return url.endsWith('/offices') ? { offices } : { jobs };
    },
  });
  return { requested, rows };
}
const job = (id, name, offices) => ({
  id, title: 'Platform Engineer', absolute_url: `https://job-boards.greenhouse.io/acme/jobs/${id}`,
  location: { name }, ...(offices ? { offices } : {}),
});

{
  const vague = ['Hybrid', 'Remote', '', 'Multiple Locations', '3 Locations', 'Headquarters', 'Remote, Hybrid', 'Remote / On-site'];
  const { requested, rows } = await scan(vague.map((name, i) => job(i + 1, name, [SAN_JOSE])), []);
  const verdicts = rows.map((row) => usLocationVerdict(row.location, row.url));
  check(verdicts.every((v) => v === 'us'), 'a vague place is filled from the office address', rows.map((r) => r.location));
  check(requested.length === 1, 'offices already in the answer cost no extra request', requested);
  check(rows[2].location === 'HQ · San Jose, CA, United States', 'a blank place leaves no stray separator', rows[2].location);
}
{
  const { rows } = await scan([job(1, 'Hybrid', [LONDON]), job(2, 'Hybrid', [])], []);
  check(usLocationVerdict(rows[0].location) === 'non_us', 'a foreign office stays out of US-only', rows[0].location);
  check(rows[1].location === 'Hybrid', 'no office leaves the place as printed', rows[1].location);
}
{
  const stated = ['Austin, TX', 'Remote (Canada)', 'Hybrid - London'];
  const { requested, rows } = await scan(stated.map((name, i) => job(i + 1, name, [SAN_JOSE])), []);
  check(rows.every((row, i) => row.location === stated[i]), 'a stated place is never changed', rows.map((r) => r.location));
  check(requested.length === 1, 'a board that states its places is read once', requested);
}
{
  // A board whose answer carries no offices still uses the separate office list.
  const { requested, rows } = await scan([job(7, 'Hybrid')],
    [{ ...SAN_JOSE, departments: [{ jobs: [{ id: 7 }] }] }]);
  check(requested.length === 2 && rows[0].location === 'Hybrid · HQ · San Jose, CA, United States',
    'the separate office list supplies the address too', { requested, location: rows[0].location });
}
{
  const row = (id, extra) => ({
    id, title: 'Site Reliability Engineer', location: 'Austin, TX', ...extra,
    jobUrl: `https://jobs.ashbyhq.com/acme/${id}`,
  });
  const rows = await ashby.fetch({ name: 'Acme', careers_url: 'https://jobs.ashbyhq.com/acme' }, {
    fetchJson: async () => ({ jobs: [row('a', { isListed: true }), row('b', { isListed: false }), row('c', {})] }),
  });
  check(rows.map((r) => r.url.at(-1)).join() === 'a,c',
    'an Ashby role marked as not listed is left out; one without the mark is kept', rows.map((r) => r.url));
}
