# Troubleshooting

Every expected failure resolves with an `ErrorResult` that has a `code`, a `message` you can show to users and, when the person can fix it, `guidance` codes. This page is organized by code.

- [Camera](#camera)
- [Loading the model](#loading-the-model)
- [Content Security Policy](#content-security-policy)
- [Measuring](#measuring)
- [Size recommendations](#size-recommendations)
- [Measurements look wrong](#measurements-look-wrong)
- [Frameworks and tests](#frameworks-and-tests)

## Camera

| Code                             | What to check                                                                                                                                                                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CAMERA_INSECURE_CONTEXT`        | Serve the page over HTTPS. `http://localhost` works during development, but a phone opening `http://192.168.x.x` doesn't. Use HTTPS for testing on other devices too, for example with a tunnel.                                                                                                              |
| `CAMERA_UNSUPPORTED`             | The browser has no camera API. Some apps' built-in browsers don't provide it. Ask users to open the page in their regular browser.                                                                                                                                                                            |
| `CAMERA_PERMISSION_DENIED`       | The user declined, or blocked the camera for the site earlier, which needs resetting in the site settings. A `Permissions-Policy: camera=()` header also blocks it. In an `<iframe>`, add `allow="camera"`. On macOS and Windows, the browser itself also needs camera access in the system privacy settings. |
| `CAMERA_NOT_FOUND`               | No camera is connected, or the system hides it from the browser.                                                                                                                                                                                                                                              |
| `CAMERA_NOT_READABLE`            | Another app, such as a video call, is using the camera. Close it and try again.                                                                                                                                                                                                                               |
| `CAMERA_CONSTRAINTS_UNSATISFIED` | No camera supports the requested `width`, `height` or `facingMode`. Request less.                                                                                                                                                                                                                             |
| `CAMERA_PLAYBACK_FAILED`         | The stream started, but the video didn't play. `setupCamera()` mutes the video and sets `playsInline`. If the browser still blocks playback, call `setupCamera()` from a click handler.                                                                                                                       |
| `CAMERA_TIMEOUT`                 | The stream didn't start within `timeoutMs` (default 10 s). Some virtual cameras take longer. Increase `timeoutMs`.                                                                                                                                                                                            |
| `CAMERA_ABORTED`                 | You aborted the `signal`, or called `setupCamera()` again for the same video. It's usually not an error to show, for example during React StrictMode's double mount.                                                                                                                                          |
| `CAMERA_ERROR`                   | Anything else. `cause` has the browser's error.                                                                                                                                                                                                                                                               |

## Loading the model

`MODEL_LOAD_FAILED` means the runtime or the model couldn't be downloaded or started. `cause` says which. Common reasons:

- The network, a proxy or an ad blocker blocks `cdn.jsdelivr.net` or `storage.googleapis.com`. [Host the files yourself](../README.md#hosting-the-model-files-yourself).
- A Content Security Policy blocks them. See [below](#content-security-policy).
- The browser has no WebAssembly SIMD. See [browser support](./browser-support.md).
- `wasmBaseUrl` or `modelAssetPath` points to the wrong place, or to a different MediaPipe version than `MEDIAPIPE_VERSION`. The runtime and the package's MediaPipe version must match.

The GPU delegate falls back to the CPU on its own when WebGL isn't available. Check `measurer.delegate`. If results look broken on one device's GPU, compare with `delegate: "CPU"`.

## Content Security Policy

With the default asset locations, add:

```
script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net;
connect-src 'self' https://cdn.jsdelivr.net https://storage.googleapis.com;
```

When you host the runtime and the model yourself, `script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'` is enough.

- `'wasm-unsafe-eval'` allows compiling WebAssembly. Without it, loading fails with `MODEL_LOAD_FAILED`.
- MediaPipe also sends [usage metrics](./privacy.md#mediapipes-usage-metrics) to `https://odml.pa.googleapis.com`. The policies above block them, and the browser logs the blocked request in the console. Measuring isn't affected. To allow them, add the host to `connect-src`.
- If you show photos through object URLs (`URL.createObjectURL()`), you also need `img-src blob:`. `createImageBitmap(file)` doesn't.

## Measuring

| Code                    | What to check                                                                                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FRAME_NOT_READY`       | The video hasn't started, or an image hasn't loaded. Wait for `setupCamera()`, or for the image's `decode()`.                                                   |
| `PERSON_NOT_DETECTED`   | Nobody is in view, or the person is too dark or too small. Improve the light, and make sure the whole body is visible.                                          |
| `KEYPOINTS_NOT_VISIBLE` | Both shoulders and both hips must be visible. Step back, and don't cover the hips with the hands or a bag.                                                      |
| `DETECTION_FAILED`      | MediaPipe threw. `cause` has the error.                                                                                                                         |
| `MEASURER_DISPOSED`     | The measurer was used after `dispose()`. Create a new one.                                                                                                      |
| `MEASURER_NOT_READY`    | `useBodyMeasurement`'s `capture()` was called before the camera and the model were ready. Wait for `status === "running"`.                                      |
| `CAPTURE_TIMEOUT`       | `capture()` didn't get `frames` good frames within `timeoutMs`. `guidance` says what kept the frames from being used.                                           |
| `CAPTURE_UNSTABLE`      | The frames were good, but the measurements kept changing. The person should hold still. Also check the light, because noisy video makes the silhouette flicker. |
| `CAPTURE_ABORTED`       | `stop()` was called, the `signal` was aborted, or `start()` or another `capture()` replaced it.                                                                 |

`capture()` ignores frames with `FULL_BODY_NOT_VISIBLE`, `STEP_BACK`, `FACE_CAMERA`, `TURN_SIDEWAYS`, `ARMS_AWAY_FROM_BODY` or `STAND_STRAIGHT`. Show each frame's `guidance` with the `onFrame` callback, so people know what to change:

| Guidance                | Tell the person                                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| `FULL_BODY_NOT_VISIBLE` | Make sure your whole body, head to feet, is in view.                                                       |
| `STEP_BACK`             | Step back. (The body touches the edge of the frame.)                                                       |
| `STEP_CLOSER`           | Step closer. (The body is small in the frame, so the measurements are less precise.)                       |
| `FACE_CAMERA`           | Face the camera.                                                                                           |
| `TURN_SIDEWAYS`         | Turn 90°, so your side faces the camera.                                                                   |
| `ARMS_AWAY_FROM_BODY`   | Hold your arms slightly away from your body.                                                               |
| `STAND_FEET_APART`      | Stand with your feet hip-width apart. (Needed for the inseam.)                                             |
| `STAND_STRAIGHT`        | Stand up straight, with straight legs. (The torso leans, the knees are bent, or the legs are spread wide.) |
| `HOLD_STILL`            | Hold still.                                                                                                |
| `CHECK_HEIGHT`          | Check the height you entered. (It's implausible, or more than 25% off from what the camera sees.)          |

## Size recommendations

| Code                          | What to check                                                                                                                                                                                                                                                   |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INVALID_SIZE_CHART`          | The message lists every problem. `validateSizeChart(chart)` returns the same list, for example to check charts at build time. Editors can validate JSON charts against `body-measurement-ai/size-chart.schema.json`.                                            |
| `MEASUREMENTS_NOT_CALIBRATED` | The measurements are in pixels. Calibrate the measurer, for example with the user's height. With the default `auto` calibration, a frame stays in pixels when neither the user's height nor the world landmarks can be used. Check `result.calibration.method`. |
| `NO_MATCHING_MEASUREMENTS`    | None of the measurements matches a dimension in the chart. Chest, waist and hip need circumferences, which need the segmentation mask (`segmentation: true`, the default). `combineViews()` adds them, estimated from the front view when there's no side view. |

## Measurements look wrong

- **Check `guidance` first.** Most bad values come from a pose or framing problem that a code describes.
- **Check the calibration.** `result.calibration.method` says how pixels became centimetres. The user's height is the most reliable scale. The world-landmark scale is an estimate, and `CHECK_HEIGHT` means the two disagree.
- **Clothing.** The widths come from the silhouette, so loose clothing, coats and long hair add to them.
- **Background and light.** Use a plain background and even light. The segmentation mask has trouble with people in front of busy or similarly colored backgrounds.
- **Camera position.** Place the camera at about waist height, level, 2–3 m away. A tilted camera stretches the body, and wide-angle lenses distort it near the edges of the frame.
- **Confidence.** Show `confidence`, and let users correct the values. The accuracy hasn't been validated against tape measurements yet. See the [benchmark](../benchmark/README.md).

## Frameworks and tests

- **Next.js:** components that use the camera or `useBodyMeasurement` need `"use client"`. Importing the package on the server is safe. See the [Next.js example](../examples/nextjs).
- **ESM only:** the package has no CommonJS build. Jest doesn't transform `node_modules` by default, so it fails on ESM packages. Use its ESM mode, or exclude the package from `transformIgnorePatterns`. Vitest works out of the box.
- **Unit tests:** Node has no camera, WebGL or MediaPipe runtime. Test your logic with `analyzePose()` and recorded landmarks, or mock `createBodyMeasurer()`.
