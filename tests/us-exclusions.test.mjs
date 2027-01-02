// tests/us-exclusions.test.mjs — the shipped Exclude list, and the dashboard's
// "Tidy this list for US jobs", which names that list's German terms by hand.
// In the root suite because it reads both the template and a web module.
import { pass, fail, warn, ROOT } from './helpers.mjs';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import * as yaml from 'js-yaml';
import { buildTitleFilter } from '../title-keywords.mjs';

console.log('\nStarter Exclude list');

const check = (ok, name, detail) => (ok ? pass(name) : fail(`${name}: ${detail}`));
const source = readFileSync(join(ROOT, 'templates/portals.example.yml'), 'utf8').replace(/\r\n/g, '\n');
const { negative } = yaml.load(source).title_filter;

const keeps = buildTitleFilter({ negative });
check(keeps('Senior JavaScript Engineer') && !keeps('Java Developer'),
  'the shipped list excludes Java and not JavaScript', JSON.stringify(negative.filter((w) => /java/i.test(w))));

const block = source.match(/# -- German student[^\n]*\n([\s\S]*?)# Qualified rather than/)?.[1] ?? '';
const german = [...block.matchAll(/^\s*- "([^"]+)"/gm)].map((m) => m[1]);
check(german.length >= 9, 'the German block of the template is found', `${german.length} terms`);

// Core-only installs have no web/ at all (see profile-keywords-parity.test.mjs).
if (!existsSync(join(ROOT, 'web'))) {
  warn('web/ is absent: the US exclude list is not checked');
} else {
  const { usExclusions } = await import(pathToFileURL(join(ROOT, 'web/src/lib/role-keywords.mjs')).href);
  const { removed } = usExclusions(negative);
  const expected = [...german, 'Kundenbetreuung'].sort();
  check(JSON.stringify([...removed].sort()) === JSON.stringify(expected),
    'the US list drops exactly the German terms of the shipped one', JSON.stringify(removed));
}
