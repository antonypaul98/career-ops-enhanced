# Safe synthetic demo archive

This archive is a **code-and-fixture rehearsal**, not proof of live job discovery,
physical Mac/Safari behavior, model availability, application submission, or an
employer receipt.

## What the CI artifact contains

The Web CI job packages the exact Git-tracked source tree for its commit and adds
`DEMO_ARTIFACT_MANIFEST.json` with the full source SHA, smoke-test command,
expected safety result, privacy boundary, license reference, and rollback
instruction. A sibling `.sha256` file authenticates the compressed archive.

The archive is built with `git archive`, so ignored runtime data—CVs, candidate
profiles, tracker rows, reports, generated PDFs, environment files, credentials,
and local configuration—cannot enter it.

## Verify and rehearse

On macOS or Linux:

```bash
shasum -a 256 -c career-ops-safe-demo-<sha>.tar.gz.sha256
tar -xzf career-ops-safe-demo-<sha>.tar.gz
cd career-ops-safe-demo-<sha>
npm install --ignore-scripts
npm --prefix web ci --ignore-scripts
node --test web/tests/lib/demo-package-offline-rehearsal.test.mjs
```

Expected result: every rehearsal test passes; the fictional package is labelled
demo-only, rejects source/PDF tampering, cannot obtain application approval,
does not invoke a submit callback, and creates no application tracker.

The full Web CI job also runs the complete web tests, TypeScript typecheck, and
production build before publishing the archive.

## Dependency and retention limits

The web application uses the committed `web/package-lock.json`. The core
package currently has no committed root lockfile and is installed from
`package.json`; this prevents calling the archive fully reproducible.

GitHub Actions artifacts are temporary. This CI artifact is an inspectable
checkpoint only—not the durable preserved demo required for release readiness.
A durable GitHub release remains blocked until the repository Release App is
configured and all live acceptance gates pass.

## Privacy, license, and rollback

- Fixture data is fictional and carries no candidate identity or application.
- Submission is disabled by schema and executor checks.
- Source is MIT licensed; see `LICENSE`. Brand use remains subject to
  `TRADEMARK.md`.
- Rollback is deletion of the extracted directory; the rehearsal performs no
  external writes or messages.
