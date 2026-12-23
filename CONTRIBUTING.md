# Contributing to SafeShare

Start with a small change you can demonstrate on a synthetic file. An inspector example, a better keyboard interaction or a well-tested rule is welcome. Please keep private material out of issues, screenshots, fixtures and logs.

## Local checks

Use Node.js 24, npm and Poppler tools. Install dependencies with `npm ci --ignore-scripts`. Install the test browser with `npx playwright install chromium`, or set `CHROMIUM_PATH` to an existing Chromium executable.

- `npm run build && npm start` serves the app on localhost. Rebuild after a source edit.
- `npm test` runs pure tests, including malformed files and rule boundaries.
- `npm run verify` type-checks, runs unit tests, builds and exercises both entry points.
- `SAFESHARE_BROWSER=firefox npm run test:e2e` repeats browser checks with a Playwright Firefox installation.

## Add a detection rule

The extension point is the exported `rules: Rule[]` in [src/rules.ts](src/rules.ts). Rules are reviewed, compiled-in code. They receive recognized text one line at a time. A rule has a short label, a global regular expression and an optional predicate. For example, a contributor could propose a format used by a fictional public service.

```ts
{
  label: 'Case reference',
  match: /\bCASE-[A-Z]{2}-\d{6}\b/g,
  accept: value => !value.endsWith('000000'),
},
```

Add a positive test for `CASE-AB-123456`, a negative test for `CASE-AB-000000` and a near miss in [tests/rules.test.mjs](tests/rules.test.mjs). Test a line split into several OCR words. Keep regular expressions bounded, avoid nested ambiguous repetition and never send text to another service. Earlier rules take precedence on overlapping spans. Each match maps to the full source boxes it touches. The user decides whether to cover it.

Explain how often false positives might occur. For a new document type, start a discussion in an issue with sample bytes, parser bounds, a proposed export strategy and a way to verify the output independently. Keep inspection-only formats clearly labeled.

## Pull requests

Explain what changed, the risk it addresses and how you tested the real entry point. Include screenshots for UI changes using the bundled examples. Run the suite without network access during file processing. Avoid committing generated bundles, private examples or unrelated dependency churn. Changes are contributed under the [MIT license](LICENSE).

If a defect could expose private data, follow [SECURITY.md](SECURITY.md).

## Maintainer release process

A pull request always runs with read-only repository permissions. On the upstream main branch, a push whose entire commit message is `Release SafeShare vX.Y.Z` and matches the version in package.json also publishes a GitHub release after verification. Update docs/RELEASE.md and the version in the app and build notes before releasing. The publish job downloads only the tested artifacts, checks their digests and creates a new release at that exact commit. It never overwrites a release. Ordinary pushes only run verification.
