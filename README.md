# Body Measurement AI

`body-measurement-ai` estimates body measurements from a webcam feed, entirely in the browser. It uses [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) to find 33 body landmarks and a person-segmentation mask, then measures height, shoulder, chest, waist and hip widths, inseam and arm length. It works with any front-end stack, including React and Next.js.

> [!NOTE]
> Measurements are in **pixels** of the analysed frame. They describe where the body is in the image, not its size in centimetres or inches.

## Features

- **Seven measurements per frame**: height, shoulder width, chest width, waist width, hip width, inseam and arm length.
- **Silhouette-based widths.** Torso widths come from the segmentation mask, not from the distance between joints.
- **Confidence per measurement**, plus the method used (`silhouette`, `landmarks` or `estimated`) and overlay points that show where each one was taken.
- **On-device.** Video frames never leave the browser.
- **No exceptions** for expected failures. Functions return results with a machine-readable error `code`.
- **Model-independent core.** `analyzePose()` turns landmarks and a mask into measurements, so you can run your own pose pipeline.

## Installation

```bash
npm install body-measurement-ai
```

## Requirements

| Requirement    | Details                                                                                                                                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser        | Chrome/Edge 91+, Firefox 89+, Safari 16.4+. MediaPipe's runtime needs WebAssembly SIMD. WebGL2 is used when available, with an automatic CPU fallback.                                               |
| Secure context | Browsers only allow camera access over HTTPS, or `http://localhost` during development.                                                                                                              |
| Network        | The first `createBodyMeasurer()` call downloads the MediaPipe runtime (about 15 MB) and a model (6–31 MB). Browsers cache both. See [hosting the files yourself](#hosting-the-model-files-yourself). |
| Modules        | ESM only. Use a bundler (Next.js, Vite, webpack, …) or native `import`.                                                                                                                              |

## Quick start

```ts
import { createBodyMeasurer, isErrorResult, setupCamera } from "body-measurement-ai";

const video = document.querySelector("video")!;

const camera = await setupCamera(video);
if (isErrorResult(camera)) throw new Error(camera.message);

const measurer = await createBodyMeasurer();
if (isErrorResult(measurer)) throw new Error(measurer.message);

measurer.start(video, (result) => {
  if (!result.success) {
    console.warn(result.code, result.message);
    return;
  }
  const { height, waistWidth } = result.measurements;
  console.log(height?.value, waistWidth?.value);
});
```

## React / Next.js

```tsx
"use client"; // Next.js App Router: this component uses browser APIs.

import { useEffect, useRef, useState } from "react";
import {
  createBodyMeasurer,
  isErrorResult,
  setupCamera,
  stopCamera,
  type MeasureResult,
  type MeasurementName,
} from "body-measurement-ai";

const LABELS: Record<MeasurementName, string> = {
  height: "Height",
  shoulderWidth: "Shoulder width",
  chestWidth: "Chest width",
  waistWidth: "Waist width",
  hipWidth: "Hip width",
  inseam: "Inseam",
  armLength: "Arm length",
};

export default function BodyMeasurement() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [result, setResult] = useState<MeasureResult | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    // Aborting on cleanup keeps React StrictMode's double mount from leaking a camera stream.
    const controller = new AbortController();
    let dispose = () => {};

    void (async () => {
      const camera = await setupCamera(video, { signal: controller.signal });
      if (isErrorResult(camera)) {
        if (camera.code !== "CAMERA_ABORTED") setResult(camera);
        return;
      }

      const measurer = await createBodyMeasurer();
      if (isErrorResult(measurer)) {
        if (!controller.signal.aborted) setResult(measurer);
        return;
      }
      if (controller.signal.aborted) {
        measurer.dispose();
        return;
      }

      measurer.start(video, setResult, { minIntervalMs: 250 });
      dispose = () => measurer.dispose();
    })();

    return () => {
      controller.abort();
      dispose();
      stopCamera(video);
    };
  }, []);

  return (
    <div>
      <video ref={videoRef} autoPlay muted playsInline />
      {result && !result.success && <p role="alert">{result.message}</p>}
      {result?.success && (
        <ul>
          {(Object.keys(LABELS) as MeasurementName[]).map((name) => {
            const measurement = result.measurements[name];
            return (
              measurement && (
                <li key={name}>
                  {LABELS[name]}: {Math.round(measurement.value)} {measurement.unit}
                </li>
              )
            );
          })}
        </ul>
      )}
    </div>
  );
}
```

Keep `"use client"` at the top of any component that uses the camera. Importing `body-measurement-ai` is safe during server-side rendering, because MediaPipe is only loaded when `createBodyMeasurer()` runs.

## Taking good measurements

- Show the whole body, from head to feet, with a little margin.
- Face the camera and stand upright. Hold the arms slightly away from the body, and stand with the feet hip-width apart.
- Wear fitted clothing, and use a plain, well-lit background.
- Put the camera at about waist height, level, 2–3 m away.

## Measurements

| Name            | How it's measured                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `height`        | Top of the head to the floor. The head top comes from the silhouette; without segmentation it's estimated from face proportions. |
| `shoulderWidth` | Distance between the shoulder landmarks.                                                                                         |
| `chestWidth`    | Silhouette width about 30% of the way from the shoulders to the hips.                                                            |
| `waistWidth`    | Narrowest silhouette width between 50% and 80% of the way from the shoulders to the hips.                                        |
| `hipWidth`      | Widest silhouette width around the hip landmarks.                                                                                |
| `inseam`        | Crotch to floor, found from the gap between the legs.                                                                            |
| `armLength`     | Shoulder to elbow to wrist, averaged over the visible arms.                                                                      |

A measurement is left out when the body parts it needs aren't visible, rather than guessed. Each value comes with:

- `confidence`: a 0–1 reliability score. It drops when landmarks are hard to see, when part of a measurement is estimated, or when the arms touch the torso and distort a width.
- `method`: `silhouette`, `landmarks` or `estimated`.

## API

### `createBodyMeasurer(options?)`

Loads the model and resolves with a `BodyMeasurer`, or with a `MODEL_LOAD_FAILED` error.

| Option                       | Default  | Description                                                                  |
| ---------------------------- | -------- | ---------------------------------------------------------------------------- |
| `model`                      | `"full"` | `"lite"` (fastest), `"full"` or `"heavy"` (most accurate).                   |
| `modelAssetPath`             | –        | URL of a `.task` model file. Overrides `model`.                              |
| `wasmBaseUrl`                | jsDelivr | Folder with the MediaPipe WebAssembly files.                                 |
| `delegate`                   | `"GPU"`  | `"GPU"` falls back to `"CPU"` automatically when WebGL isn't available.      |
| `segmentation`               | `true`   | Needed for chest, waist and hip widths, inseam and the most accurate height. |
| `minLandmarkVisibility`      | `0.5`    | Landmarks less visible than this are ignored.                                |
| `minPoseDetectionConfidence` | `0.5`    | Minimum confidence for detecting a person.                                   |
| `minPosePresenceConfidence`  | `0.5`    | Minimum confidence that the person is still present.                         |
| `minTrackingConfidence`      | `0.5`    | Minimum confidence to keep tracking between frames.                          |

### `BodyMeasurer`

| Member                                       | Description                                                                                                                      |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `measure(frame, timestampMs?)`               | Measures one video, image, canvas, `ImageBitmap`, `ImageData` or `VideoFrame`. Runs synchronously and returns a `MeasureResult`. |
| `start(video, onResult, { minIntervalMs }?)` | Measures every new video frame, or at most every `minIntervalMs`, until `stop()`.                                                |
| `stop()`                                     | Stops the loop started by `start()`.                                                                                             |
| `dispose()`                                  | Stops and releases the model.                                                                                                    |
| `delegate`                                   | `"GPU"` or `"CPU"`: the delegate actually in use.                                                                                |

### `MeasureResult`

```ts
type MeasureResult = MeasureSuccess | ErrorResult;

interface MeasureSuccess {
  success: true;
  measurements: Partial<Record<MeasurementName, Measurement>>;
  confidence: number; // Median of the measurement confidences.
  landmarks: Landmark[]; // 33 landmarks, normalized to [0, 1]. Index them with LANDMARK.
  overlay: Partial<Record<MeasurementName, Point[]>>; // Where each measurement was taken, in frame pixels.
  frameWidth: number;
  frameHeight: number;
  timestampMs: number;
}

interface Measurement {
  value: number;
  unit: "px" | "cm" | "in";
  confidence: number; // 0–1
  method: "silhouette" | "landmarks" | "estimated";
}
```

Check `result.success`, or use `isErrorResult(result)`, to narrow the union.

### `analyzePose(frame, options?)`

The model-independent core. Pass the frame size, the 33 normalized landmarks and, optionally, a segmentation mask (`{ data, width, height }` with one 0–1 value per pixel). You get the same `MeasureResult` back. Use it with your own MediaPipe setup, in a worker, or with recorded landmark data.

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

## Errors

Expected failures resolve with an `ErrorResult` instead of throwing:

```ts
interface ErrorResult {
  success: false;
  code: ErrorCode;
  message: string; // Human-readable, safe to show to users.
  cause?: unknown; // The underlying error, when there is one.
}
```

| Code                             | Meaning                                                                          |
| -------------------------------- | -------------------------------------------------------------------------------- |
| `CAMERA_INSECURE_CONTEXT`        | The page isn't served over HTTPS or localhost.                                   |
| `CAMERA_UNSUPPORTED`             | The browser has no camera API.                                                   |
| `CAMERA_PERMISSION_DENIED`       | The user or browser policy blocked camera access.                                |
| `CAMERA_NOT_FOUND`               | No camera is connected.                                                          |
| `CAMERA_NOT_READABLE`            | The camera is in use by another app, or a hardware error occurred.               |
| `CAMERA_CONSTRAINTS_UNSATISFIED` | No camera supports the requested resolution or facing mode.                      |
| `CAMERA_PLAYBACK_FAILED`         | The stream started but the video element couldn't play it.                       |
| `CAMERA_TIMEOUT`                 | The stream didn't start within `timeoutMs`.                                      |
| `CAMERA_ABORTED`                 | Setup was cancelled via `signal`, or superseded by another `setupCamera()` call. |
| `CAMERA_ERROR`                   | Any other camera failure. See `cause`.                                           |
| `MODEL_LOAD_FAILED`              | The runtime or the model couldn't be loaded. See `cause`.                        |
| `MEASURER_DISPOSED`              | `measure()` was called after `dispose()`.                                        |
| `FRAME_NOT_READY`                | The frame has no image data yet, for example a video that hasn't started.        |
| `DETECTION_FAILED`               | MediaPipe threw an error. See `cause`.                                           |
| `PERSON_NOT_DETECTED`            | Nobody was found in the frame.                                                   |
| `KEYPOINTS_NOT_VISIBLE`          | A person was found, but the shoulders and hips aren't all visible.               |

## Privacy

Frames are processed on the device and are never uploaded by this package. The only network requests download the MediaPipe runtime and model, from the CDNs above or from your own server.

## Migrating from v1

v2 replaces TensorFlow.js PoseNet with MediaPipe and introduces a new API. See the [migration guide](./docs/migration-v2.md).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).

## License

This project is licensed under the MIT License. See the [LICENSE](./LICENSE) file for details. MediaPipe is licensed under Apache 2.0.
