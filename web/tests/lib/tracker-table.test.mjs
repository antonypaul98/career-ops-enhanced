import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseApplications } from '../../src/lib/tracker-table.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const ALIASES = {
  '#': 'num',
  date: 'date',
  company: 'company',
  via: 'via',
  role: 'role',
  score: 'score',
  status: 'status',
  pdf: 'pdf',
  report: 'report',
  notes: 'notes',
};

const TRACKER = `# Applications Tracker

| # | Date | Company | Via | Role | Score | Status | PDF | Report | Notes |
|---|------|---------|-----|------|-------|--------|-----|--------|-------|
| 1 | 2026-09-23 | Example | Agency | Frontend Engineer | 4.0/5 | Applied | ✅ | [001](../reports/001-example.md) | fixture |
`;

const markets = [
  ['DE', 'Datum', 'Firma', 'Rolle'], ['PL', 'Data', 'Firma', 'Rola'],
  ['PT', 'Data', 'Empresa', 'Vaga'], ['DA', 'Dato', 'Virksomhed', 'Rolle'],
  ['ID', 'Tanggal', 'Perusahaan', 'Role'], ['EN', 'Date', 'Company', 'Role'],
  ['ES', 'Fecha', 'Empresa', 'Puesto'],
];

test('parses header columns when the data root does not contain system files', (t) => {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'career-ops-data-'));
  const systemRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'career-ops-system-'));
  t.after(() => {
    fs.rmSync(dataRoot, { recursive: true, force: true });
    fs.rmSync(systemRoot, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(systemRoot, 'tracker-aliases.json'), JSON.stringify(ALIASES));

  assert.deepEqual(parseApplications(TRACKER, dataRoot, systemRoot), [
    {
      n: '1',
      date: '2026-09-23',
      company: 'Example',
      via: 'Agency',
      role: 'Frontend Engineer',
      location: '',
      score: '4.0/5',
      status: 'Applied',
      pdf: '✅',
      report: '[001](../reports/001-example.md)',
      notes: 'fixture',
      applyLink: '',
      followUp: '',
    },
  ]);
});

test('ignores a data-root alias table that cannot map the required columns', (t) => {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'career-ops-data-'));
  const systemRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'career-ops-system-'));
  t.after(() => {
    fs.rmSync(dataRoot, { recursive: true, force: true });
    fs.rmSync(systemRoot, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(dataRoot, 'tracker-aliases.json'), '{}');
  fs.writeFileSync(path.join(systemRoot, 'tracker-aliases.json'), JSON.stringify(ALIASES));

  const [row] = parseApplications(TRACKER, dataRoot, systemRoot);
  assert.equal(row.via, 'Agency');
  assert.equal(row.score, '4.0/5');
  assert.equal(row.status, 'Applied');
});

for (const [market, date, company, role] of markets) {
  test(`${market}: real shared aliases parse reordered tracker with Location and Via`, () => {
    const md = `| ${company} | Status | # | ${date} | Location | Via | ${role} | Score | PDF | Report | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
| Acme | Applied | 41 | 2026-01-02 | Berlin | Example Agency | Engineer | 4.2/5 | ✅ | [41](reports/041.md) | keep this note |`;
    assert.deepEqual(parseApplications(md, root), [{
      n: '41', date: '2026-01-02', company: 'Acme', via: 'Example Agency', role: 'Engineer', location: 'Berlin',
      score: '4.2/5', status: 'Applied', pdf: '✅', report: '[41](reports/041.md)', notes: 'keep this note',
      applyLink: '', followUp: '',
    }]);
  });
}

test('headerless tracker keeps data whose cells contain localized header words', () => {
  const md = '| 41 | 2026-01-02 | Firma | Rolle | 4.2/5 | Applied | ✅ | [41](reports/041.md) | Status |';
  assert.deepEqual(parseApplications(md, root), [{
    n: '41', date: '2026-01-02', company: 'Firma', via: '', role: 'Rolle', location: '', score: '4.2/5',
    status: 'Applied', pdf: '✅', report: '[41](reports/041.md)', notes: 'Status',
    applyLink: '', followUp: '',
  }]);
});

test('the stored posting URL fills Apply Link for an evaluated tracker row', () => {
  const url = 'https://jobs.ashbyhq.com/example/0d43bfa8-79ff-4a87-aace-de09dcad6c7b';
  const md = `| # | Date | Company | Role | Status | Score | PDF | Report | Notes | URL |
|---|---|---|---|---|---|---|---|---|---|
| 2 | 2026-12-17 | Example | Engineer | Evaluated | 2.8/5 | ❌ | [002](reports/002-example.md) | Fixture | ${url} |
| 1 | 2026-12-16 | Example | Analyst | Evaluated | 3.1/5 | ❌ | [001](reports/001-example.md) | Fixture | |\n`;
  const rows = parseApplications(md, root);
  assert.deepEqual(rows.map(({ n, applyLink }) => [n, applyLink]), [['2', url], ['1', '']]);
});

test('preserves a valid explicit link and ignores an unsafe fallback', () => {
  const md = `| # | Date | Company | Role | Status | Score | PDF | Report | Notes | Apply Link | URL |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 2026-12-16 | Example | Engineer | Evaluated | 3/5 | ❌ | — | Fixture | [Opening](https://jobs.example.com/1) | https://jobs.example.com/2 |
| 2 | 2026-12-16 | Example | Analyst | Evaluated | 3/5 | ❌ | — | Fixture | — | javascript:alert(1) |
| 3 | 2026-12-16 | Example | Support | Evaluated | 3/5 | ❌ | — | Fixture | http://jobs.example.com/3 | https://jobs.example.com/3 |`;
  assert.deepEqual(parseApplications(md, root).map(row => row.applyLink),
    ['[Opening](https://jobs.example.com/1)', '', 'https://jobs.example.com/3']);
});
