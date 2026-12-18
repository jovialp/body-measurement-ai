# Changelog

## 2.2.0

### Minor Changes

- Size recommendations, a React hook, examples and documentation.

  - **Size recommendations.** `recommendSize(measurements, chart, options)` picks the best size from a garment's size chart. It takes a `fit` preference (`slim`, `regular` or `relaxed`) and per-dimension `weights`, and returns a confidence, how each dimension compares with the size, and a ranking of every size. `validateSizeChart()` checks charts, and their JSON schema is exported as `body-measurement-ai/size-chart.schema.json`. `SAMPLE_SIZE_CHART` is an illustrative chart for demos and tests. New error codes: `INVALID_SIZE_CHART`, `MEASUREMENTS_NOT_CALIBRATED` and `NO_MATCHING_MEASUREMENTS`.
  - **React hook.** `useBodyMeasurement(video, options)` from `body-measurement-ai/react` runs the camera and the model for a component. It returns the `status`, the latest `result`, the `error` and `capture()`. It's safe under StrictMode, and applies calibration changes without reloading the model. React 18 or later is an optional peer dependency. New error code: `MEASURER_NOT_READY`.
  - **Leg posture.** `STAND_STRAIGHT` now also flags bent knees and widely spread legs, which push the thighs into the hip measurement and shorten the body. `capture()` skips those frames, and results lower the confidence of `height`, `inseam`, `hipWidth` and `hipDepth`.
  - **Examples and documentation.** A plain TypeScript demo, deployed to GitHub Pages, and a Next.js example. An API reference, and guides for browser support, privacy and troubleshooting.
  - **Privacy.** The README said that the only network requests download the MediaPipe runtime and model. MediaPipe also sends usage metrics, which don't include images or video, to Google. See the [privacy guide](https://github.com/jovialp/body-measurement-ai/blob/master/docs/privacy.md).

  `ErrorCode` has four new codes. Code that handles every `ErrorCode` exhaustively needs them too.

## 2.1.0

### Minor Changes

- Real-world units, side views, circumferences, stable captures and pose guidance.

  - **Calibration.** Measurements are now converted to centimetres by default (`unit: "in"` for inches). The default `calibration: { method: "auto" }` uses the user's height when `userHeightCm` is given, and MediaPipe's metric world landmarks otherwise. When both are available, the world landmarks cross-check the entered height. `reference-object` calibration uses an object of known length in the frame, and `{ method: "none" }` keeps the previous pixel values. Every result reports the `calibration` it used. `measurer.setCalibration()` changes it at runtime.
  - **Side view.** With `view: "side"`, the measurer returns `chestDepth`, `waistDepth` and `hipDepth`.
  - **Circumferences.** `combineViews(front, side)` turns front widths and side depths into `chestCircumference`, `waistCircumference` and `hipCircumference` (ellipse model). Front-view results include estimated circumferences, with lower confidence.
  - **`measurer.capture(video, options)`** waits for consecutive good frames that agree with each other and resolves with their trimmed means. New error codes: `CAPTURE_TIMEOUT`, `CAPTURE_UNSTABLE`, `CAPTURE_ABORTED`. `aggregateResults()` exposes the aggregation.
  - **Guidance.** Every result has `guidance` codes: `FULL_BODY_NOT_VISIBLE`, `STEP_BACK`, `STEP_CLOSER`, `FACE_CAMERA`, `TURN_SIDEWAYS`, `ARMS_AWAY_FROM_BODY`, `STAND_FEET_APART`, `STAND_STRAIGHT`, `HOLD_STILL` and `CHECK_HEIGHT`. Error results can include them too.
  - `measure()` accepts `{ view }`, and `start()` accepts `view`.
  - `MeasurementName` has six new names. Code that builds a complete `Record<MeasurementName, …>` needs the new keys, or `Partial<Record<MeasurementName, …>>`.
  - Adds an accuracy benchmark harness (`benchmark/`) for comparing results with tape measurements.

  If you relied on pixel values, pass `calibration: { method: "none" }`.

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
