# Body Measurement AI

`body-measurement-ai` estimates shoulder width, hip width and height from a webcam feed using [TensorFlow.js](https://www.tensorflow.org/js) and [PoseNet](https://github.com/tensorflow/tfjs-models/tree/master/posenet). It runs entirely in the browser and works in any front-end app, including React and Next.js.

> [!NOTE]
> Measurements are **pixel distances between body keypoints** in the analysed frame, not centimetres or inches. Use them for relative comparisons; they are not clothing sizes.

## Features

- **Pose detection** with PoseNet, running in the browser on WebGL.
- **Measurements** of shoulder width, hip width and height. Keypoints the model isn't confident about are ignored rather than guessed.
- **No exceptions.** Every function resolves with its result or an `ErrorResult` that has a machine-readable `code`.
- **Camera helpers** with a timeout, cancellation (`AbortSignal`) and cleanup (`stopCamera`).

## Installation

```bash
npm install body-measurement-ai
```

## Requirements

- A browser with WebGL and camera access. Browsers only allow camera access in a secure context: HTTPS, or `http://localhost` during development.
- The first call to `loadPosenet()` downloads the PoseNet model weights from Google's CDN (`storage.googleapis.com`).
- The package is ESM-only. Use it with a bundler (Next.js, Vite, webpack, …) or native `import`.

## Usage

### React / Next.js

```tsx
"use client"; // Next.js App Router: this component uses browser APIs.

import { useEffect, useRef, useState } from "react";
import {
  detectPose,
  isErrorResult,
  loadPosenet,
  setupCamera,
  stopCamera,
  type PoseResult,
} from "body-measurement-ai";

export default function BodyMeasurement() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [result, setResult] = useState<PoseResult | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    // Aborting on cleanup keeps React StrictMode's double mount from leaking a camera stream.
    const controller = new AbortController();
    let frame = 0;

    const run = async () => {
      const camera = await setupCamera(video, { signal: controller.signal });
      if (isErrorResult(camera)) {
        if (camera.code !== "CAMERA_ABORTED") setResult(camera);
        return;
      }

      const net = await loadPosenet();
      if (controller.signal.aborted) return;
      if (isErrorResult(net)) {
        setResult(net);
        return;
      }

      let lastRun = 0;
      // The next frame is only scheduled after detection finishes, so runs never overlap.
      const loop = async (now: number) => {
        if (now - lastRun >= 1000) {
          lastRun = now;
          const pose = await detectPose(video, net);
          if (controller.signal.aborted) return;
          setResult(pose);
        }
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);
    };

    void run();

    return () => {
      controller.abort();
      cancelAnimationFrame(frame);
      stopCamera(video);
    };
  }, []);

  return (
    <div>
      <video ref={videoRef} width={640} height={480} autoPlay muted playsInline />
      {result && isErrorResult(result) ? (
        <p role="alert">{result.message}</p>
      ) : result ? (
        <ul>
          <li>Shoulder width: {Math.round(result.shoulderWidth)} px</li>
          <li>Hip width: {Math.round(result.hipWidth)} px</li>
          <li>Height: {Math.round(result.height)} px</li>
        </ul>
      ) : (
        <p>Starting camera…</p>
      )}
    </div>
  );
}
```

### Next.js notes

- Keep `"use client"` at the top of any component that uses the camera.
- `next dev` on `localhost` can use the camera. Deployed sites must be served over HTTPS.

## API

### `setupCamera(video, options?)`

Starts the webcam, attaches it to `video` and plays it. Resolves with the video element, or with an `ErrorResult`.

| Option | Default | Description |
| --- | --- | --- |
| `width`, `height` | `640`, `480` | Requested resolution. The browser may pick the closest one it supports. |
| `facingMode` | – | `"user"` (front camera) or `"environment"` (rear camera). |
| `timeoutMs` | `10000` | Give up with `CAMERA_TIMEOUT` if the stream doesn't start in time. |
| `signal` | – | An `AbortSignal`. Aborting stops the stream and resolves with `CAMERA_ABORTED`. |

### `stopCamera(video)`

Stops every camera track attached to `video` and detaches the stream.

### `loadPosenet(config?)`

Loads PoseNet. The optional `config` is passed through to [`posenet.load()`](https://github.com/tensorflow/tfjs-models/tree/master/posenet#loading-a-pre-trained-posenet-model). Resolves with the model, or with a `MODEL_LOAD_FAILED` error.

### `detectPose(input, net, options?)`

Detects one pose in a video, image, canvas or `ImageData` and returns `Measurements` (in pixels), or an `ErrorResult`.

| Option | Default | Description |
| --- | --- | --- |
| `minKeypointScore` | `0.5` | Keypoints scoring below this are ignored. |
| `minPoseScore` | `0.1` | Poses scoring below this count as "no person". |
| `flipHorizontal` | `false` | Mirror the input before detection. |

Measurements:

| Field | Definition |
| --- | --- |
| `shoulderWidth` | Distance between the left and right shoulder keypoints. |
| `hipWidth` | Distance between the left and right hip keypoints. |
| `height` | Distance between the nose and the left ankle keypoints. |

### `isErrorResult(value)`

Type guard that returns `true` for an `ErrorResult`, so TypeScript narrows the rest of the union:

```ts
const camera = await setupCamera(video);
if (isErrorResult(camera)) {
  console.error(camera.code, camera.message);
  return;
}
// `camera` is an HTMLVideoElement here.
```

## Errors

Functions never throw for expected failures. They resolve with:

```ts
interface ErrorResult {
  success: false;
  message: string; // Human-readable, safe to show to users.
  code?: ErrorCode; // Always set by this package.
  cause?: unknown; // The underlying error, when there is one.
}
```

| Code | Meaning |
| --- | --- |
| `CAMERA_INSECURE_CONTEXT` | The page isn't served over HTTPS or localhost. |
| `CAMERA_UNSUPPORTED` | The browser has no camera API. |
| `CAMERA_PERMISSION_DENIED` | The user or browser policy blocked camera access. |
| `CAMERA_NOT_FOUND` | No camera is connected. |
| `CAMERA_NOT_READABLE` | The camera is in use by another app, or a hardware error occurred. |
| `CAMERA_CONSTRAINTS_UNSATISFIED` | No camera supports the requested resolution or facing mode. |
| `CAMERA_PLAYBACK_FAILED` | The stream started but the video element couldn't play it. |
| `CAMERA_TIMEOUT` | The stream didn't start within `timeoutMs`. |
| `CAMERA_ABORTED` | Setup was cancelled via `signal`, or superseded by another `setupCamera()` call. |
| `CAMERA_ERROR` | Any other camera failure. See `cause`. |
| `MODEL_LOAD_FAILED` | PoseNet couldn't be loaded. See `cause`. |
| `PERSON_NOT_DETECTED` | No confident pose was found in the frame. |
| `KEYPOINTS_NOT_VISIBLE` | A person was found, but a keypoint needed for the measurements wasn't visible. |
| `DETECTION_FAILED` | Pose detection threw an error. See `cause`. |

## Types

```ts
interface Measurements {
  shoulderWidth: number;
  hipWidth: number;
  height: number;
}

type PoseResult = Measurements | ErrorResult;
```

## Development

```bash
npm install
npm run build
```

## License

This project is licensed under the MIT License. See the [LICENSE](./LICENSE) file for details.
