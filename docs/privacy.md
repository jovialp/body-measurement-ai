# Privacy

## What stays on the device

Camera frames, images, landmarks, segmentation masks and measurements are processed in the browser. This package doesn't upload them, and it has no analytics of its own.

The camera only runs between `setupCamera()` and `stopCamera()`, or until the `signal` passed to `setupCamera()` is aborted. `useBodyMeasurement` releases it when the component unmounts or `enabled` becomes `false`.

## Network requests

| What                    | Default host             | When                                                       |
| ----------------------- | ------------------------ | ---------------------------------------------------------- |
| MediaPipe runtime       | `cdn.jsdelivr.net`       | `createBodyMeasurer()`                                     |
| Pose model              | `storage.googleapis.com` | `createBodyMeasurer()`                                     |
| MediaPipe usage metrics | `odml.pa.googleapis.com` | Every 60 s while a measurer exists, and when it's disposed |

Like any HTTP request, these reveal the user's IP address and browser to the host. To avoid the first two, [host the runtime and the model yourself](../README.md#hosting-the-model-files-yourself).

## MediaPipe's usage metrics

MediaPipe Tasks sends metrics about its performance and use to Google. Its privacy notice (in `node_modules/@mediapipe/tasks-vision/NOTICE`) says that the input images and video aren't sent, and:

> You are responsible for obtaining informed consent from your app users about Google's processing of MediaPipe metrics data as required by applicable law.

MediaPipe has no option to turn the metrics off. A [Content Security Policy](./troubleshooting.md#content-security-policy) whose `connect-src` doesn't include `https://odml.pa.googleapis.com` blocks them. Measuring keeps working, and the browser logs the blocked request in the console.

## Measurements are personal data

Body measurements describe a person and, together with other data, can identify them. In many places they're personal data, for example under the GDPR. If you store or send them:

- Ask before starting the camera, and say what you measure and why.
- Keep only the measurements you need. Don't store video or frames.
- Let users see, correct and delete their measurements.
- Treat the values as estimates, and show their confidence.

This isn't legal advice. Check what applies to your product.
