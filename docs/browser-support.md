# Browser support

| Browser             | Minimum version | Notes                                                                                 |
| ------------------- | --------------- | ------------------------------------------------------------------------------------- |
| Chrome, Edge        | 91              | Desktop and Android.                                                                  |
| Firefox             | 89              | Desktop and Android.                                                                  |
| Safari              | 16.4            | macOS and iOS. Browsers on iOS generally use Safari's engine, so its version applies. |
| In-app web browsers | –               | Some apps' built-in browsers block the camera. See below.                             |

These are the first versions with WebAssembly SIMD, which MediaPipe's runtime requires.

## What the browser needs

- **WebAssembly with SIMD.** See above.
- **WebGL2**, for the default `delegate: "GPU"`. Without it, the measurer falls back to the CPU automatically. `measurer.delegate` says which one is in use.
- **`navigator.mediaDevices.getUserMedia()`** in a [secure context](https://developer.mozilla.org/docs/Web/Security/Secure_Contexts): HTTPS, or `http://localhost` during development. Only needed for the camera. `measure()` also works on images.
- **ES2020.** The package is published as ES2020 modules. Your bundler can transpile them for older targets, but the WebAssembly SIMD requirement still applies.

`start()` and `capture()` use `requestVideoFrameCallback()` when the browser has it, and `requestAnimationFrame()` otherwise.

## Mobile

- The `lite` model is the best fit for phones: `createBodyMeasurer({ model: "lite" })`. `heavy` is usually too slow for live use.
- `setupCamera()` sets `muted` and `playsInline` on the video, which iOS needs to play the camera inline instead of in full screen.
- Use `facingMode: "environment"` for the rear camera, for example when someone else holds the phone.
- Measuring needs the whole body in view, 2–3 m from the camera. In practice the phone needs a stand.

## In-app browsers

The built-in browsers of some social and messaging apps don't allow camera access, or ask in ways users don't expect. `setupCamera()` then resolves with `CAMERA_UNSUPPORTED` or `CAMERA_PERMISSION_DENIED`. Tell users to open the page in their regular browser.

## Server-side rendering

Importing the package is safe on the server, because nothing runs at import time. The camera, the model and `useBodyMeasurement` only work in the browser. In the Next.js App Router, use them in client components (`"use client"`).
