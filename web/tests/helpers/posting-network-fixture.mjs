// Test-only Node preload. No production environment bypass exists: replace the
// transport for one fictional URL, reject every other outbound HTTPS request.
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
export const postingUrl = 'https://example.com/jobs/synthetic-engineer';
export const job = {
  '@type': 'JobPosting', title: 'Synthetic Engineer', url: postingUrl,
  hiringOrganization: { name: 'Example Co' }, employmentType: 'FULL_TIME',
  jobLocation: { address: { addressCountry: 'US' } },
  description: 'Synthetic Engineer: build Python data pipelines. Eligibility needs confirmation. Work with SQL, test data transformations and maintain fictional infrastructure. This is a fictional offline fixture with no real vacancy, employer contact or application authorization.',
};
export const postingText = JSON.stringify(job, null, 2);
export function installPostingFixture() {
  https.request = (url, options, callback) => {
    if (String(url) !== postingUrl) throw Error('Offline fixture refused outbound HTTPS');
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () => queueMicrotask(() => {
      const res = new PassThrough();
      res.statusCode = 200; res.headers = { 'content-type': 'application/ld+json' };
      callback(res); res.end(JSON.stringify(job));
    });
    return req;
  };
  syncBuiltinESMExports();
}
if (process.env.DAILY_FIXTURE_CLI === 'antigravity') installPostingFixture();
