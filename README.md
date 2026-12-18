# Body Measurement AI

`body-measurement-ai` estimates body measurements from a webcam feed, entirely in the browser. It uses [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) to find 33 body landmarks and a person-segmentation mask. From those it measures height, shoulder, chest, waist and hip widths, body depths, chest, waist and hip circumferences, inseam and arm length, in centimetres or inches. It can then suggest a size from a garment's size chart. It works with any front-end stack, and has a React hook that also works in Next.js.

> [!IMPORTANT]
> These are estimates from a single camera. Their accuracy hasn't been validated against tape measurements of real people yet. The [benchmark](./benchmark/README.md) describes how to measure it. Show users the confidence, and let them correct the values.

**[Demo](https://jovialp.github.io/body-measurement-ai/)** · [API reference](https://jovialp.github.io/body-measurement-ai/api/) · [Examples](#examples) · [Troubleshooting](./docs/troubleshooting.md)

## Features

- **Real units.** Calibrate with the user's height, with MediaPipe's metric 3D landmarks (no input needed), or with an object of known size, such as a bank card.
- **Silhouette-based widths and depths.** Torso widths and depths come from the segmentation mask, not from the distance between joints.
- **Circumferences.** Combine a front and a side capture to get chest, waist and hip circumferences.
- **Size recommendations.** `recommendSize()` maps the measurements onto a size chart, with a fit preference and a confidence. Charts are plain JSON, with a published schema.
- **React hook.** `useBodyMeasurement()` runs the camera and the model for a component, and cleans up after it, including under StrictMode.
- **Stable captures.** `capture()` waits for consecutive good frames that agree with each other, then combines them.
- **Pose guidance.** Every result says what the person should change: step back, face the camera, move the arms away from the body, and so on.
- **Confidence per measurement**, plus the method used (`silhouette`, `landmarks` or `estimated`) and overlay points that show where each one was taken.
- **On-device.** Video frames never leave the browser. See [privacy](./docs/privacy.md) for the requests that MediaPipe makes.
- **No exceptions** for expected failures. Functions return results with a machine-readable error `code`.
- **Model-independent core.** `analyzePose()` turns landmarks and a mask into measurements, so you can run your own pose pipeline.

## Installation

```bash
npm install body-measurement-ai
```

## Requirements

| Requirement    | Details                                                                                                                                                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Browser        | Chrome/Edge 91+, Firefox 89+, Safari 16.4+. MediaPipe's runtime needs WebAssembly SIMD. WebGL2 is used when available, with an automatic CPU fallback. See [browser support](./docs/browser-support.md).                                                                             |
| Secure context | Browsers only allow camera access over HTTPS, or `http://localhost` during development.                                                                                                                                                                                              |
| Network        | The first `createBodyMeasurer()` call downloads the MediaPipe runtime (about 15 MB) and a model (6–31 MB). Browsers cache both. See [hosting the files yourself](#hosting-the-model-files-yourself). MediaPipe also sends usage metrics to Google. See [privacy](./docs/privacy.md). |
| Modules        | ESM only. Use a bundler (Next.js, Vite, webpack, …) or native `import`.                                                                                                                                                                                                              |

## Quick start

```ts
import { createBodyMeasurer, isErrorResult, setupCamera } from "body-measurement-ai";

const video = document.querySelector("video")!;

const camera = await setupCamera(video);
if (isErrorResult(camera)) throw new Error(camera.message);

// The user's height makes the scale reliable. Without it, MediaPipe's 3D landmarks are used.
const measurer = await createBodyMeasurer({ calibration: { userHeightCm: 175 } });
if (isErrorResult(measurer)) throw new Error(measurer.message);

measurer.start(video, (result) => {
  if (!result.success) {
    console.warn(result.code, result.message);
    return;
  }
  const { waistWidth, inseam } = result.measurements;
  console.log(waistWidth?.value, inseam?.value, result.guidance); // centimetres
});
```

## Capturing front and side

`capture()` measures until enough consecutive frames show a good pose and agree with each other. Capture the front, ask the user to turn 90°, capture the side, then combine the two views into circumferences:

```ts
import { combineViews, createBodyMeasurer, isErrorResult } from "body-measurement-ai";

const measurer = await createBodyMeasurer({ calibration: { userHeightCm: 175 } });
if (isErrorResult(measurer)) throw new Error(measurer.message);

const front = await measurer.capture(video, {
  view: "front",
  onFrame: (frame) => showGuidance(frame), // For example "Step back", "Arms away from the body".
});
if (!front.success) throw new Error(front.message);

const side = await measurer.capture(video, { view: "side" });
const body = combineViews(front.measurements, side.success ? side.measurements : undefined);

console.log(body.chestCircumference, body.waistCircumference, body.hipCircumference);
```

Without a side view, `combineViews()` (and every front-view result) still estimates circumferences from the widths and typical body proportions. Those come with `method: "estimated"` and a lower confidence.

## Size recommendations

`recommendSize()` compares the measurements with a size chart and picks the best size:

```ts
import { combineViews, recommendSize, SAMPLE_SIZE_CHART } from "body-measurement-ai";

const body = combineViews(front.measurements, side.success ? side.measurements : undefined);
const size = recommendSize(body, SAMPLE_SIZE_CHART, { fit: "regular" });

if (size.success) {
  console.log(size.size, size.confidence); // For example "M" and 0.72.
  for (const d of size.dimensions) console.log(d.dimension, d.measured, d.fit); // "waist", 81.5, "within"
}
```

A chart lists body measurement ranges for each size, from smallest to largest. Chest, waist and hip are circumferences. The other dimensions are `height`, `inseam`, `shoulderWidth` and `armLength`.

```json
{
  "$schema": "https://raw.githubusercontent.com/jovialp/body-measurement-ai/master/size-charts/size-chart.schema.json",
  "name": "Example T-shirt",
  "unit": "cm",
  "sizes": [
    {
      "label": "S",
      "measurements": { "chest": { "min": 86, "max": 94 }, "waist": { "min": 70, "max": 78 } }
    },
    {
      "label": "M",
      "measurements": { "chest": { "min": 94, "max": 102 }, "waist": { "min": 78, "max": 86 } }
    }
  ]
}
```

- Every chart dimension with a calibrated measurement counts, weighted by the measurement's confidence and by `weights`. By default, chest, waist and hip count twice as much as the others.
- `fit` decides between sizes: `"slim"` prefers sizes where the body is near the top of each range, `"relaxed"` near the bottom.
- The result has the `size`, a heuristic `confidence`, how each dimension compares with that size (`below`, `within` or `above`), and a `ranking` of every size.
- `validateSizeChart(chart)` lists a chart's problems. The JSON schema is published as `body-measurement-ai/size-chart.schema.json`.

`SAMPLE_SIZE_CHART` (also in [size-charts/](./size-charts)) is illustrative, not any brand's real chart. Use your garments' own charts.

## React / Next.js

`useBodyMeasurement()` from `body-measurement-ai/react` starts the camera, loads the model and measures every frame. It releases everything when the component unmounts or `enabled` becomes `false`, and is safe under React StrictMode.

```tsx
"use client"; // Next.js App Router: this component uses browser APIs.

import { useBodyMeasurement } from "body-measurement-ai/react";
import { useRef, useState } from "react";

export default function BodyMeasurement() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [heightCm, setHeightCm] = useState(175);
  const { status, result, error, capture } = useBodyMeasurement(videoRef, {
    // Calibration changes apply to the running model, without reloading it.
    measurer: { calibration: { userHeightCm: heightCm } },
  });

  async function captureFront() {
    const front = await capture({ view: "front" });
    if (front.success) console.log(front.measurements);
  }

  return (
    <div>
      <input type="number" value={heightCm} onChange={(e) => setHeightCm(e.target.valueAsNumber)} />
      <video ref={videoRef} autoPlay muted playsInline />
      <p role="status">{error?.message ?? (result && !result.success ? result.message : status)}</p>
      <button type="button" disabled={status !== "running"} onClick={() => void captureFront()}>
        Capture
      </button>
      {result?.success && <p>Waist width: {result.measurements.waistWidth?.value.toFixed(1)} cm</p>}
    </div>
  );
}
```

| Option          | Default           | Description                                                                                                       |
| --------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| `enabled`       | `true`            | `false` stops the camera and releases the model.                                                                  |
| `camera`        | –                 | `setupCamera()` options. Changing them restarts the camera.                                                       |
| `measurer`      | –                 | `createBodyMeasurer()` options. Changing them reloads the model, except `calibration`, which applies immediately. |
| `minIntervalMs` | `100`             | Minimum time between live results.                                                                                |
| `view`          | measurer's `view` | View for live results.                                                                                            |

It returns `status` (`"idle"`, `"starting"`, `"running"`, `"capturing"` or `"error"`), the latest `result`, the `error` that stopped measuring, and `capture(options?)`. `capture()` pauses the live results, runs the measurer's `capture()`, then resumes them. Before `status` is `"running"`, it resolves with `MEASURER_NOT_READY`. Options are compared by value, so inline objects don't restart anything.

The hook needs React 18 or later. In Next.js, keep `"use client"` at the top of any component that uses it. Importing `body-measurement-ai` is safe during server-side rendering, because MediaPipe is only loaded when `createBodyMeasurer()` runs, which the hook does in the browser.

## Examples

- **[Live demo](https://jovialp.github.io/body-measurement-ai/)**, deployed from `master`.
- [examples/vanilla](./examples/vanilla): the demo's source. Plain TypeScript with Vite: live overlay, guidance, front and side capture, photo measurement and a size suggestion.
- [examples/nextjs](./examples/nextjs): Next.js App Router with `useBodyMeasurement`, combining views and suggesting a size.

## Taking good measurements

- Show the whole body, from head to feet, with a little margin.
- For the front view, face the camera and stand upright. Hold the arms slightly away from the body, and stand with the feet hip-width apart.
- For the side view, turn 90° and let the arms hang relaxed.
- Wear fitted clothing, and use a plain, well-lit background.
- Put the camera at about waist height, level, 2–3 m away.

The `guidance` codes in every result tell you which of these needs fixing.

## Measurements

| Name                                                           | View  | How it's measured                                                                                                                       |
| -------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `height`                                                       | both  | Top of the head to the floor. The head top comes from the silhouette; without segmentation it's estimated from face proportions.        |
| `shoulderWidth`                                                | front | Distance between the shoulder landmarks.                                                                                                |
| `chestWidth`                                                   | front | Silhouette width about 30% of the way from the shoulders to the hips.                                                                   |
| `waistWidth`                                                   | front | Narrowest silhouette width between 50% and 80% of the way from the shoulders to the hips.                                               |
| `hipWidth`                                                     | front | Widest silhouette width around the hip landmarks.                                                                                       |
| `inseam`                                                       | front | Crotch to floor, found from the gap between the legs.                                                                                   |
| `armLength`                                                    | front | Shoulder to elbow to wrist, averaged over the visible arms.                                                                             |
| `chestDepth`, `waistDepth`, `hipDepth`                         | side  | Silhouette depth at the chest, the waist (about 65% of the way down the torso) and the widest part of the hips.                         |
| `chestCircumference`, `waistCircumference`, `hipCircumference` | front | Perimeter of an ellipse with the measured width and depth (Ramanujan's approximation). From a front view alone, the depth is estimated. |

A measurement is left out when the body parts it needs aren't visible, rather than guessed. Each value comes with:

- `unit`: `"cm"`, `"in"` or, when uncalibrated, `"px"`.
- `confidence`: a 0–1 reliability score. It drops when landmarks are hard to see, when part of a measurement is estimated, when the calibration is approximate, or when the arms touch the torso and distort a width.
- `method`: `silhouette`, `landmarks` or `estimated`.

## Calibration

The camera sees pixels, so a scale is needed to get centimetres. Pass `calibration` to `createBodyMeasurer()`, or change it later with `measurer.setCalibration()`.

| Calibration                                          | Use it when                                                                                                                                                                                                                             |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{ userHeightCm }` (`method: "auto"`, the default)   | You can ask for the user's height. This is the most reliable option. Without a height, `auto` uses the world landmarks. When both are available, the world landmarks cross-check the height and add `CHECK_HEIGHT` when it looks wrong. |
| `{ method: "world-landmarks" }`                      | You can't ask for anything. MediaPipe's metric 3D landmarks come from a learned body model, so expect errors of several percent.                                                                                                        |
| `{ method: "reference-object", from, to, lengthCm }` | An object of known length is held at the body's distance from the camera. For example, a bank card's long edge is 8.56 cm. `from` and `to` are its ends in frame pixels, for example tapped by the user.                                |
| `{ method: "none" }`                                 | You want pixels.                                                                                                                                                                                                                        |

`result.calibration` reports the method actually used, the scale (`cmPerPixel`) and its confidence. If the requested calibration isn't possible for a frame, for example because the feet are out of view, the method is `"none"` and the values stay in pixels. Use `unit: "in"` for inches.

## Guidance

| Code                    | Meaning                                                                      |
| ----------------------- | ---------------------------------------------------------------------------- |
| `FULL_BODY_NOT_VISIBLE` | The head or the feet aren't in the frame.                                    |
| `STEP_BACK`             | The body touches the edge of the frame.                                      |
| `STEP_CLOSER`           | The body is too small in the frame for precise measurements.                 |
| `FACE_CAMERA`           | A front view was requested, but the person isn't facing the camera.          |
| `TURN_SIDEWAYS`         | A side view was requested, but the person isn't side-on.                     |
| `ARMS_AWAY_FROM_BODY`   | The arms touch the torso, which distorts the widths.                         |
| `STAND_FEET_APART`      | The legs touch, so the inseam can't be measured.                             |
| `STAND_STRAIGHT`        | The torso leans to one side, the knees are bent or the legs are spread wide. |
| `HOLD_STILL`            | The measurements vary too much between frames (from `capture()`).            |
| `CHECK_HEIGHT`          | The entered height is implausible, or doesn't match what the camera sees.    |

`capture()` skips frames with `FULL_BODY_NOT_VISIBLE`, `STEP_BACK`, `FACE_CAMERA`, `TURN_SIDEWAYS`, `ARMS_AWAY_FROM_BODY` or `STAND_STRAIGHT`.

## API

Every export is listed in the [API reference](https://jovialp.github.io/body-measurement-ai/api/), generated from the source.

### `createBodyMeasurer(options?)`

Loads the model and resolves with a `BodyMeasurer`, or with a `MODEL_LOAD_FAILED` error.

| Option                       | Default              | Description                                                                              |
| ---------------------------- | -------------------- | ---------------------------------------------------------------------------------------- |
| `model`                      | `"full"`             | `"lite"` (fastest), `"full"` or `"heavy"` (most accurate).                               |
| `modelAssetPath`             | –                    | URL of a `.task` model file. Overrides `model`.                                          |
| `wasmBaseUrl`                | jsDelivr             | Folder with the MediaPipe WebAssembly files.                                             |
| `delegate`                   | `"GPU"`              | `"GPU"` falls back to `"CPU"` automatically when WebGL isn't available.                  |
| `segmentation`               | `true`               | Needed for torso widths and depths, circumferences, inseam and the most accurate height. |
| `calibration`                | `{ method: "auto" }` | How pixels become centimetres. See [Calibration](#calibration).                          |
| `unit`                       | `"cm"`               | `"cm"` or `"in"` for calibrated measurements.                                            |
| `view`                       | `"front"`            | Default view for `measure()`, `start()` and `capture()`.                                 |
| `minLandmarkVisibility`      | `0.5`                | Landmarks less visible than this are ignored.                                            |
| `minPoseDetectionConfidence` | `0.5`                | Minimum confidence for detecting a person.                                               |
| `minPosePresenceConfidence`  | `0.5`                | Minimum confidence that the person is still present.                                     |
| `minTrackingConfidence`      | `0.5`                | Minimum confidence to keep tracking between frames.                                      |

### `BodyMeasurer`

| Member                                             | Description                                                                                                                      |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `measure(frame, timestampMs?, { view }?)`          | Measures one video, image, canvas, `ImageBitmap`, `ImageData` or `VideoFrame`. Runs synchronously and returns a `MeasureResult`. |
| `start(video, onResult, { minIntervalMs, view }?)` | Measures every new video frame, or at most every `minIntervalMs`, until `stop()`.                                                |
| `capture(video, options?)`                         | Resolves with a `CaptureResult` once `frames` consecutive good frames vary by at most `maxVariation`. See below.                 |
| `setCalibration(calibration)`                      | Changes the calibration for the following frames.                                                                                |
| `stop()`                                           | Stops `start()`, or ends a running `capture()` with `CAPTURE_ABORTED`.                                                           |
| `dispose()`                                        | Stops and releases the model.                                                                                                    |
| `delegate`                                         | `"GPU"` or `"CPU"`: the delegate actually in use.                                                                                |

`capture()` options:

| Option          | Default           | Description                                                                         |
| --------------- | ----------------- | ----------------------------------------------------------------------------------- |
| `view`          | measurer's `view` | `"front"` or `"side"`.                                                              |
| `frames`        | `30`              | Consecutive good frames to combine.                                                 |
| `maxVariation`  | `0.05`            | Maximum coefficient of variation (standard deviation / mean) for every measurement. |
| `timeoutMs`     | `15000`           | Then resolves with `CAPTURE_UNSTABLE` or `CAPTURE_TIMEOUT`.                         |
| `minIntervalMs` | `0`               | Minimum time between measured frames.                                               |
| `signal`        | –                 | Aborting resolves with `CAPTURE_ABORTED`.                                           |
| `onFrame`       | –                 | Called with each frame's `MeasureResult`, for live feedback.                        |

A successful `CaptureResult` has the combined `measurements` (trimmed means), their `variation`, `confidence`, `calibration`, `view` and the number of `frames`.

### `MeasureResult`

```ts
type MeasureResult = MeasureSuccess | ErrorResult;

interface MeasureSuccess {
  success: true;
  view: "front" | "side";
  measurements: Partial<Record<MeasurementName, Measurement>>;
  confidence: number; // Median of the measurement confidences.
  calibration: { method: CalibrationMethod; cmPerPixel?: number; confidence: number };
  guidance: GuidanceCode[]; // Empty when the pose and framing look good.
  landmarks: Landmark[]; // 33 landmarks, normalized to [0, 1]. Index them with LANDMARK.
  overlay: Partial<Record<MeasurementName, Point[]>>; // Where each measurement was taken, in frame pixels.
  frameWidth: number;
  frameHeight: number;
  timestampMs: number;
}

interface Measurement {
  value: number;
  unit: "cm" | "in" | "px";
  confidence: number; // 0–1
  method: "silhouette" | "landmarks" | "estimated";
}
```

Check `result.success`, or use `isErrorResult(result)`, to narrow the union.

### `analyzePose(frame, options?)`

The model-independent core. Pass the frame size, the 33 normalized landmarks and, optionally, the world landmarks (for calibration) and a segmentation mask (`{ data, width, height }` with one 0–1 value per pixel). It takes the same `view`, `calibration`, `unit` and `minLandmarkVisibility` options and returns the same `MeasureResult`. Use it with your own MediaPipe setup, in a worker, or with recorded landmark data.

### Utilities

- `combineViews(front, side?)` merges front and side measurements and computes circumferences.
- `aggregateResults(results)` combines several successful `MeasureResult`s into trimmed means with their variation. `capture()` uses it.
- `ellipsePerimeter(width, depth)` is Ramanujan's approximation of an ellipse's perimeter.
- `CM_PER_INCH` is `2.54`.

### Size charts

- `recommendSize(measurements, chart, { fit, weights }?)` resolves with a `SizeRecommendation` or an `ErrorResult`. See [Size recommendations](#size-recommendations).
- `validateSizeChart(chart)` returns a list of problems, empty for a valid chart.
- `SAMPLE_SIZE_CHART` is an illustrative chart for demos and tests.
- `body-measurement-ai/size-chart.schema.json` is the JSON schema for charts.

### React

- `useBodyMeasurement(video, options?)`, from `body-measurement-ai/react`. `video` is a ref or the element itself. See [React / Next.js](#react--nextjs).

### Camera helpers

- `setupCamera(video, { width, height, facingMode, timeoutMs, signal }?)` starts the webcam, attaches it to `video` and plays it. It resolves with the video element or an `ErrorResult`. Aborting `signal` stops the stream.
- `stopCamera(video)` stops every track attached to `video` and detaches the stream.

### Constants

- `LANDMARK` maps landmark names to indices, for example `LANDMARK.leftShoulder === 11`.
- `POSE_CONNECTIONS` lists the landmark index pairs that make up the skeleton, for drawing.
- `POSE_MODEL_URLS`, `DEFAULT_WASM_BASE_URL` and `MEDIAPIPE_VERSION` are the default asset locations and the pinned MediaPipe version.

## Hosting the model files yourself

By default, the runtime is loaded from jsDelivr and the models from Google Cloud Storage. To serve them from your own origin, for example for offline use, a strict CSP or privacy reasons:

1. Copy `node_modules/@mediapipe/tasks-vision/wasm/` to your public folder, for example `public/mediapipe/`.
2. Download a model from `POSE_MODEL_URLS`, for example into `public/models/`.
3. Point the measurer at them:

```ts
const measurer = await createBodyMeasurer({
  wasmBaseUrl: "/mediapipe",
  modelAssetPath: "/models/pose_landmarker_full.task",
});
```

With a Content Security Policy, allow WebAssembly compilation, and, when using the defaults, the CDN hosts:

```
script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net;
connect-src 'self' https://cdn.jsdelivr.net https://storage.googleapis.com;
```

This policy also blocks MediaPipe's [usage metrics](./docs/privacy.md#mediapipes-usage-metrics). To allow them, add `https://odml.pa.googleapis.com` to `connect-src`. See [troubleshooting](./docs/troubleshooting.md#content-security-policy) for more.

## Errors

Expected failures resolve with an `ErrorResult` instead of throwing:

```ts
interface ErrorResult {
  success: false;
  code: ErrorCode;
  message: string; // Human-readable, safe to show to users.
  cause?: unknown; // The underlying error, when there is one.
  guidance?: GuidanceCode[]; // What the person can change, when known.
}
```

| Code                             | Meaning                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| `CAMERA_INSECURE_CONTEXT`        | The page isn't served over HTTPS or localhost.                                        |
| `CAMERA_UNSUPPORTED`             | The browser has no camera API.                                                        |
| `CAMERA_PERMISSION_DENIED`       | The user or browser policy blocked camera access.                                     |
| `CAMERA_NOT_FOUND`               | No camera is connected.                                                               |
| `CAMERA_NOT_READABLE`            | The camera is in use by another app, or a hardware error occurred.                    |
| `CAMERA_CONSTRAINTS_UNSATISFIED` | No camera supports the requested resolution or facing mode.                           |
| `CAMERA_PLAYBACK_FAILED`         | The stream started but the video element couldn't play it.                            |
| `CAMERA_TIMEOUT`                 | The stream didn't start within `timeoutMs`.                                           |
| `CAMERA_ABORTED`                 | Setup was cancelled via `signal`, or superseded by another `setupCamera()` call.      |
| `CAMERA_ERROR`                   | Any other camera failure. See `cause`.                                                |
| `MODEL_LOAD_FAILED`              | The runtime or the model couldn't be loaded. See `cause`.                             |
| `MEASURER_DISPOSED`              | The measurer was used after `dispose()`.                                              |
| `FRAME_NOT_READY`                | The frame has no image data yet, for example a video that hasn't started.             |
| `DETECTION_FAILED`               | MediaPipe threw an error. See `cause`.                                                |
| `PERSON_NOT_DETECTED`            | Nobody was found in the frame.                                                        |
| `KEYPOINTS_NOT_VISIBLE`          | A person was found, but the shoulders and hips aren't all visible.                    |
| `CAPTURE_TIMEOUT`                | `capture()` didn't see enough good frames in time. `guidance` says why.               |
| `CAPTURE_UNSTABLE`               | `capture()` saw good frames, but their measurements kept changing.                    |
| `CAPTURE_ABORTED`                | `capture()` was stopped, aborted, or replaced by `start()` or another `capture()`.    |
| `MEASURER_NOT_READY`             | `useBodyMeasurement`'s `capture()` was called before the camera and model were ready. |
| `INVALID_SIZE_CHART`             | `recommendSize()` got an invalid chart. The message lists the problems.               |
| `MEASUREMENTS_NOT_CALIBRATED`    | `recommendSize()` got pixel measurements. Calibrate the measurer.                     |
| `NO_MATCHING_MEASUREMENTS`       | None of the measurements matches a dimension in the size chart.                       |

The [troubleshooting guide](./docs/troubleshooting.md) explains what to check for each code.

## Privacy

Frames are processed on the device. This package never uploads them and has no analytics. It downloads the MediaPipe runtime and model, from the CDNs above or from your own server. MediaPipe itself also sends usage metrics, which don't include the images or video, to Google. Its notice makes you responsible for getting your users' consent to that. See [privacy](./docs/privacy.md) for the details, and for how to block the metrics.

## Documentation

- [API reference](https://jovialp.github.io/body-measurement-ai/api/)
- [Browser support](./docs/browser-support.md)
- [Troubleshooting](./docs/troubleshooting.md), including Content Security Policy
- [Privacy](./docs/privacy.md)
- [Accuracy benchmark](./benchmark/README.md)
- [Migration guide from v1](./docs/migration-v2.md)

## Migrating from v1

v2 replaces TensorFlow.js PoseNet with MediaPipe and introduces a new API. See the [migration guide](./docs/migration-v2.md).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).

## License

This project is licensed under the MIT License. See the [LICENSE](./LICENSE) file for details. MediaPipe is licensed under Apache 2.0.
