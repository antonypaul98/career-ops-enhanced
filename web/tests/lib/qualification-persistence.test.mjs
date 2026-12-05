import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  saveEvidenceEntry,
  loadEvidenceVault,
} from '../../../enhanced/evidence-vault.mjs';

const fixture = {
  kind: 'project',
  claim: 'Built fictional test pipelines.',
  context: 'Fictional test project',
  resumeScope: 'contextual_claim',
  source: 'automated-test',
  status: 'user_confirmed',
  preserveExisting: true,
};

async function isolated(fn) {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), 'qualification-test-')
  );

  fs.mkdirSync(path.join(root, 'data'));

  try {
    await fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('confirmed evidence survives reload', async () => {
  await isolated(async root => {
    await saveEvidenceEntry(root, fixture);

    const vault = loadEvidenceVault({ root });

    assert.equal(vault.entries.length, 1);
    assert.equal(vault.entries[0].claim, fixture.claim);
    assert.equal(vault.entries[0].status, 'user_confirmed');
  });
});

test('repeat confirmation creates no duplicate', async () => {
  await isolated(async root => {
    await saveEvidenceEntry(root, fixture);
    await saveEvidenceEntry(root, fixture);

    assert.equal(
      loadEvidenceVault({ root }).entries.length, 1
    );
  });
});

test('source-verified evidence cannot be downgraded', async () => {
  await isolated(async root => {
    await saveEvidenceEntry(root, {
      ...fixture,
      status: 'source_verified',
    });

    await saveEvidenceEntry(root, fixture);

    assert.equal(
      loadEvidenceVault({ root }).entries[0].status,
      'source_verified'
    );
  });
});

test('rejected evidence cannot be silently promoted', async () => {
  await isolated(async root => {
    await saveEvidenceEntry(root, {
      ...fixture,
      status: 'rejected',
    });

    await assert.rejects(
      saveEvidenceEntry(root, fixture)
    );

    assert.equal(
      loadEvidenceVault({ root }).entries[0].status,
      'rejected'
    );
  });
});
