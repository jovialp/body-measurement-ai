# Changelog

## 2.0.0

### Major Changes

- Replace TensorFlow.js PoseNet with MediaPipe Pose Landmarker and introduce an API that doesn't depend on the model. See the [migration guide](https://github.com/jovialp/body-measurement-ai/blob/master/docs/migration-v2.md).

  - `createBodyMeasurer()` returns a measurer with `measure()`, `start()`, `stop()` and `dispose()`. It replaces `loadPosenet()` and `detectPose()`.
  - Seven measurements: `height` (now top of the head to the floor), `shoulderWidth`, silhouette-based `chestWidth`, `waistWidth` and `hipWidth`, `inseam` and `armLength`. Each one has a `confidence` and a `method`, and comes with overlay points.
  - Results are a discriminated union on `success`, and `ErrorResult.code` is always set. New error codes: `FRAME_NOT_READY` and `MEASURER_DISPOSED`.
  - `analyzePose()` exposes the model-independent measurement core.
  - MediaPipe loads lazily, with configurable runtime and model URLs and a GPU delegate that falls back to the CPU. `@tensorflow/tfjs` and `@tensorflow-models/posenet` are no longer dependencies.
  - The package now has an `exports` map and `"sideEffects": false`.

## [1.1.0] - 2026-12-16

### Fixed

- The package can be imported. `main` and `types` pointed to `dist/index.js` and `dist/index.d.ts`, which were never built.
- PoseNet loads. The unused `@tensorflow/tfjs` import was removed from the build output, so no TensorFlow.js backend was registered and model loading always failed with a misleading "check your internet connection" message.
- `detectPose()` no longer reports measurements when nobody is in frame. Keypoints scoring below `minKeypointScore` (default `0.5`) are ignored, and the result is a `PERSON_NOT_DETECTED` or `KEYPOINTS_NOT_VISIBLE` error instead of made-up values or `0`.
- `setupCamera()` no longer waits forever when the stream never loads (10 s timeout), stops the stream when setup fails, and starts playback itself.
- Error messages include the underlying reason instead of a generic message.

### Added

- `ErrorResult.code` (with the exported `ErrorCode` type) and `ErrorResult.cause`. Camera failures are mapped from the browser's error names, e.g. `NotAllowedError` becomes `CAMERA_PERMISSION_DENIED`.
- `isErrorResult()` type guard.
- `stopCamera(video)`.
- `setupCamera(video, { width, height, facingMode, timeoutMs, signal })`.
- `loadPosenet(config)`, passed through to `posenet.load()`.
- `detectPose(input, net, { minKeypointScore, minPoseScore, flipHorizontal })`. `input` can also be an image, canvas or `ImageData`.

### Changed

- The package declares `"type": "module"` and only publishes `dist/`. Previously the TypeScript sources and `tsconfig.json` were published as well.
- The build targets ES2020 instead of ES5, so it emits native `async`/`await` and is about half the size.
- README rewritten. The usage example type-checks, cancels its loop and stops the camera on unmount.

## [1.0.1] - 2024-09-26

### Changed

- Added repository metadata to `package.json`.

## [1.0.0] - 2024-09-25

- Initial release.
