import { failure, reason } from "./errors.js";
import type { ErrorResult } from "./types.js";

export interface CameraOptions {
  /** Requested frame width. Default `640`. */
  width?: number;
  /** Requested frame height. Default `480`. */
  height?: number;
  /** `"user"` (front camera) or `"environment"` (rear camera). */
  facingMode?: "user" | "environment";
  /** How long to wait for the stream to start. Default `10000` ms. */
  timeoutMs?: number;
  /** Aborting stops the camera and resolves with a `CAMERA_ABORTED` error. */
  signal?: AbortSignal;
}

/**
 * Starts the webcam and plays it in `video`.
 * Resolves with the video element once the first frame metadata is available.
 */
export async function setupCamera(
  video: HTMLVideoElement,
  options: CameraOptions = {},
): Promise<HTMLVideoElement | ErrorResult> {
  const { width = 640, height = 480, facingMode, timeoutMs = 10000, signal } = options;

  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return typeof window !== "undefined" && window.isSecureContext === false
      ? failure(
          "CAMERA_INSECURE_CONTEXT",
          "Camera access requires a secure context. Serve the page over HTTPS or from localhost.",
        )
      : failure("CAMERA_UNSUPPORTED", "This browser does not support camera access.");
  }
  if (signal?.aborted) return aborted();

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: facingMode ? { width, height, facingMode } : { width, height },
    });
  } catch (cause) {
    return cameraFailure(cause);
  }

  const release = () => {
    stopTracks(stream);
    if (video.srcObject === stream) video.srcObject = null;
  };

  if (signal?.aborted) {
    release();
    return aborted();
  }

  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;

  const loaded = await waitForMetadata(video, stream, timeoutMs, signal);
  if (loaded !== true) {
    release();
    return loaded;
  }

  try {
    await video.play();
  } catch (cause) {
    release();
    return failure(
      "CAMERA_PLAYBACK_FAILED",
      `The camera stream could not be played${reason(cause)}`,
      cause,
    );
  }
  return video;
}

/** Stops every camera track attached to `video` and detaches the stream. */
export function stopCamera(video: HTMLVideoElement): void {
  const stream = video.srcObject;
  if (stream && typeof (stream as MediaStream).getTracks === "function") {
    stopTracks(stream as MediaStream);
  }
  video.srcObject = null;
}

function waitForMetadata(
  video: HTMLVideoElement,
  stream: MediaStream,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<true | ErrorResult> {
  return new Promise((resolve) => {
    const finish = (result: true | ErrorResult) => {
      clearTimeout(timer);
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };
    // Another setupCamera() call may have replaced the stream while this one was loading.
    const onLoaded = () =>
      finish(
        video.srcObject === stream
          ? true
          : failure("CAMERA_ABORTED", "Camera setup was superseded by another setupCamera() call."),
      );
    const onError = () =>
      finish(
        failure("CAMERA_ERROR", "The video element could not load the camera stream.", video.error),
      );
    const onAbort = () => finish(aborted());
    const timer = setTimeout(
      () => finish(failure("CAMERA_TIMEOUT", `The camera did not start within ${timeoutMs} ms.`)),
      timeoutMs,
    );

    video.addEventListener("loadedmetadata", onLoaded);
    video.addEventListener("error", onError);
    signal?.addEventListener("abort", onAbort);
  });
}

function cameraFailure(cause: unknown): ErrorResult {
  const name =
    typeof cause === "object" && cause !== null ? (cause as { name?: unknown }).name : undefined;
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return failure(
        "CAMERA_PERMISSION_DENIED",
        "Camera permission was denied. Allow camera access in the browser settings and try again.",
        cause,
      );
    case "NotFoundError":
    case "DevicesNotFoundError":
      return failure("CAMERA_NOT_FOUND", "No camera was found on this device.", cause);
    case "NotReadableError":
    case "TrackStartError":
      return failure(
        "CAMERA_NOT_READABLE",
        "The camera could not be started. It may be in use by another application.",
        cause,
      );
    case "OverconstrainedError":
    case "ConstraintNotSatisfiedError":
      return failure(
        "CAMERA_CONSTRAINTS_UNSATISFIED",
        "No camera supports the requested resolution or facing mode.",
        cause,
      );
    default:
      return failure("CAMERA_ERROR", `Failed to access the camera${reason(cause)}`, cause);
  }
}

function stopTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

function aborted(): ErrorResult {
  return failure("CAMERA_ABORTED", "Camera setup was aborted.");
}
