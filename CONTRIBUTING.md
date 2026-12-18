# Contributing

## Setup

You need Node.js 22.12 or later.

```bash
npm install
```

## Scripts

| Script                  | What it does                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------- |
| `npm run build`         | Compiles `src/` to `dist/` with TypeScript 7.                                      |
| `npm run typecheck`     | Type-checks the sources, tests and config files.                                   |
| `npm run lint`          | Runs ESLint with type-aware typescript-eslint rules.                               |
| `npm run format`        | Formats everything with Prettier. `format:check` only checks.                      |
| `npm test`              | Runs the unit tests with Vitest.                                                   |
| `npm run check:package` | Checks the packed package with publint and Are the Types Wrong. Run `build` first. |
| `npm run docs`          | Generates the API reference into `docs/api/` with TypeDoc. Warnings are errors.    |

CI runs all of these on every push and pull request, and also builds both examples and runs the demo's end-to-end tests.

## Two TypeScript versions

`tsc` is TypeScript 7, installed under the alias `@typescript/native`. TypeScript 7 doesn't ship a JavaScript API yet, and typescript-eslint needs one, so `typescript` is aliased to `@typescript/typescript6`. This is the setup recommended in the [TypeScript 7 release notes](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0). Both compilers check the same code the same way.

## Tests

The unit tests don't need a camera or the model:

- `test/fixtures/synthetic-body.ts` renders a person with known dimensions, facing the camera or side-on: landmarks, world landmarks and a segmentation mask. The measurement tests check `analyzePose()` against those dimensions.
- `test/measurer.test.ts` replaces `@mediapipe/tasks-vision` with a mock. `test/fixtures/fakes.ts` has fake cameras and video elements, shared with the React hook's tests, which run in happy-dom.

Real-world accuracy is measured separately, with tape measurements of real people. See [`benchmark/README.md`](./benchmark/README.md).

## Examples

[`examples/vanilla`](./examples/vanilla) (the demo) and [`examples/nextjs`](./examples/nextjs) install the library from this repository as a packed copy. Build the library first, and run `npm install` in an example again after changing it:

```bash
npm run build
cd examples/vanilla
npm install
npm run dev
```

The demo has Playwright smoke tests that run the real model with Chromium's fake camera: `npx playwright install chromium`, `npm run build`, then `npm run test:e2e`.

## Documentation

The README covers usage, and [`docs/`](./docs) has the guides. The [API reference](https://jovialp.github.io/body-measurement-ai/api/) is generated from the TSDoc comments, so document every export. The Pages workflow publishes the demo and the API reference from `master`.

TypeDoc 0.28 depends on minimatch 10, which has moderate advisories fixed only in minimatch 11. They only affect TypeDoc's own glob patterns at build time. CI fails on any advisory in the published dependencies, and on high-severity ones in the tooling.

## Updating MediaPipe

`@mediapipe/tasks-vision` is pinned to an exact version, because the default WebAssembly URL must match the JavaScript package. When you update it, also update `MEDIAPIPE_VERSION` in `src/mediapipe.ts`. `test/version.test.ts` fails until the two match.

## Changesets

Every user-facing change needs a [changeset](https://github.com/changesets/changesets):

```bash
npx changeset
```

Pick the semver bump and describe the change for users. `npm run version-packages` applies the pending changesets: it bumps the version, updates `CHANGELOG.md` and syncs the lockfile.

## Releasing

The Release workflow automates it. While there are changesets on `master`, it keeps a "Version Packages" pull request up to date. Merging that pull request publishes the new version to npm, with provenance through [trusted publishing](https://docs.npmjs.com/trusted-publishers), and creates a GitHub release.

One-time repository setup:

1. **npm:** in the package settings on npmjs.com, add a trusted publisher for GitHub Actions: repository `jovialp/body-measurement-ai`, workflow `release.yml`, environment `npm`.
2. **Environment:** create the `npm` environment under Settings › Environments. Add required reviewers to approve each release.
3. **Pull requests:** under Settings › Actions › General, allow GitHub Actions to create and approve pull requests.
4. **Pages:** under Settings › Pages, set the source to GitHub Actions.
