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

CI runs all of these on every push and pull request.

## Two TypeScript versions

`tsc` is TypeScript 7, installed under the alias `@typescript/native`. TypeScript 7 doesn't ship a JavaScript API yet, and typescript-eslint needs one, so `typescript` is aliased to `@typescript/typescript6`. This is the setup recommended in the [TypeScript 7 release notes](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0). Both compilers check the same code the same way.

## Tests

The unit tests don't need a camera or the model:

- `test/fixtures/synthetic-body.ts` renders a person with known dimensions, facing the camera or side-on: landmarks, world landmarks and a segmentation mask. The measurement tests check `analyzePose()` against those dimensions.
- `test/measurer.test.ts` replaces `@mediapipe/tasks-vision` with a mock.

Real-world accuracy is measured separately, with tape measurements of real people. See [`benchmark/README.md`](./benchmark/README.md).

## Updating MediaPipe

`@mediapipe/tasks-vision` is pinned to an exact version, because the default WebAssembly URL must match the JavaScript package. When you update it, also update `MEDIAPIPE_VERSION` in `src/mediapipe.ts`. `test/version.test.ts` fails until the two match.

## Changesets

Every user-facing change needs a [changeset](https://github.com/changesets/changesets):

```bash
npx changeset
```

Pick the semver bump and describe the change for users. To release, `npm run version-packages` applies the pending changesets: it bumps the version, updates `CHANGELOG.md` and syncs the lockfile.
