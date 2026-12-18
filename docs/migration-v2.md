# Migrating from v1 to v2

v2 replaces TensorFlow.js PoseNet with [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) and introduces an API that doesn't depend on the model.

## Why

- PoseNet is [deprecated](https://github.com/tensorflow/tfjs-models/tree/master/posenet) in favour of `@tensorflow-models/pose-detection`. It also required TensorFlow.js 3, so apps ended up with two copies of `tfjs-core`.
- MediaPipe detects 33 landmarks (including heels and toes) and segments the person from the background. Both are needed for useful measurements, and MediaPipe doesn't need TensorFlow.js.

## Dependencies

- `@tensorflow/tfjs` and `@tensorflow-models/posenet` are no longer dependencies. Remove them from your app if you only used them through this package.
- MediaPipe's WebAssembly runtime and model are downloaded the first time `createBodyMeasurer()` runs. To serve them yourself, see [Hosting the model files yourself](../README.md#hosting-the-model-files-yourself).

## API changes

| v1                                   | v2                                                                                      |
| ------------------------------------ | --------------------------------------------------------------------------------------- |
| `setupCamera(video, options?)`       | Unchanged.                                                                              |
| `stopCamera(video)`                  | Unchanged.                                                                              |
| `isErrorResult(value)`               | Unchanged.                                                                              |
| `loadPosenet(config?)`               | `createBodyMeasurer(options?)`                                                          |
| `detectPose(input, net, options?)`   | `measurer.measure(frame)`, or `measurer.start(video, onResult)` for a loop              |
| `DetectPoseOptions.minKeypointScore` | `BodyMeasurerOptions.minLandmarkVisibility`                                             |
| `DetectPoseOptions.flipHorizontal`   | Removed. Mirror the video with CSS (`transform: scaleX(-1)`) if you want a selfie view. |
| `Measurements`, `PoseResult`         | `MeasureResult`, which is `MeasureSuccess \| ErrorResult`                               |
| `ErrorResult.code` (optional)        | Always set.                                                                             |

`measure()` is synchronous: MediaPipe runs inference on the calling thread. `start()` schedules work with `requestVideoFrameCallback` (or `requestAnimationFrame`), so detections never overlap.

## Results

v1 returned bare numbers:

```ts
const result = await detectPose(video, net);
if (isErrorResult(result)) return;
console.log(result.shoulderWidth); // number, in pixels
```

v2 returns each measurement as an object, and leaves it out when it can't be measured. Since 2.1, values are calibrated to centimetres; pass `calibration: { method: "none" }` to get pixels as in v1:

```ts
const result = measurer.measure(video);
if (!result.success) return;
console.log(result.measurements.shoulderWidth?.value); // number, in centimetres
console.log(result.measurements.shoulderWidth?.confidence); // 0–1
```

## Measurement definitions

| Measurement                                       | v1                                      | v2                                      |
| ------------------------------------------------- | --------------------------------------- | --------------------------------------- |
| `height`                                          | Nose to left ankle                      | Top of the head to the floor            |
| `shoulderWidth`                                   | Distance between the shoulder keypoints | Distance between the shoulder landmarks |
| `hipWidth`                                        | Distance between the hip keypoints      | Widest silhouette width around the hips |
| `chestWidth`, `waistWidth`, `inseam`, `armLength` | –                                       | New                                     |

Values aren't comparable between v1 and v2: `height` and `hipWidth` now measure different things.

## Error codes

All v1 codes still exist. Two changed behaviour, and two are new:

- `KEYPOINTS_NOT_VISIBLE` is only returned when the shoulders or hips can't be seen. Other missing body parts now just drop the measurements that need them.
- `MODEL_LOAD_FAILED` now covers both the WebAssembly runtime and the model download.
- New: `FRAME_NOT_READY` (the frame has no image data yet) and `MEASURER_DISPOSED` (`measure()` called after `dispose()`).

## Full example

v1:

```ts
const net = await loadPosenet();
if (isErrorResult(net)) throw new Error(net.message);

setInterval(async () => {
  const result = await detectPose(video, net);
  if (!isErrorResult(result)) console.log(result.height);
}, 1000);
```

v2:

```ts
const measurer = await createBodyMeasurer();
if (isErrorResult(measurer)) throw new Error(measurer.message);

measurer.start(
  video,
  (result) => {
    if (result.success) console.log(result.measurements.height?.value);
  },
  { minIntervalMs: 1000 },
);

// Later:
measurer.dispose();
```
