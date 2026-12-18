import * as posenet from "@tensorflow-models/posenet";
// Side-effect import: registers the WebGL and CPU backends that PoseNet runs on.
// A namespace import (`import * as tf`) is dropped from the output when unused.
import "@tensorflow/tfjs";

/** Body measurements, in pixels of the analysed frame. */
export interface Measurements {
  /** Distance between the left and right shoulder keypoints. */
  shoulderWidth: number;
  /** Distance between the left and right hip keypoints. */
  hipWidth: number;
  /** Distance between the nose and the left ankle keypoints. */
  height: number;
}

/** Machine-readable reason attached to every {@link ErrorResult} returned by this package. */
export type ErrorCode =
  | "CAMERA_UNSUPPORTED"
  | "CAMERA_INSECURE_CONTEXT"
  | "CAMERA_PERMISSION_DENIED"
  | "CAMERA_NOT_FOUND"
  | "CAMERA_NOT_READABLE"
  | "CAMERA_CONSTRAINTS_UNSATISFIED"
  | "CAMERA_PLAYBACK_FAILED"
  | "CAMERA_TIMEOUT"
  | "CAMERA_ABORTED"
  | "CAMERA_ERROR"
  | "MODEL_LOAD_FAILED"
  | "PERSON_NOT_DETECTED"
  | "KEYPOINTS_NOT_VISIBLE"
  | "DETECTION_FAILED";

/** Returned instead of throwing when camera setup, model loading or pose detection fails. */
export interface ErrorResult {
  success: false;
  message: string;
  code?: ErrorCode;
  /** The underlying error, when there is one. */
  cause?: unknown;
}

/** Either the measurements or an error. Narrow it with {@link isErrorResult}. */
export type PoseResult = Measurements | ErrorResult;

/** Anything PoseNet can analyse. */
export type PoseInput = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | ImageData;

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

export interface DetectPoseOptions {
  /** Keypoints scoring below this are ignored. Default `0.5`. */
  minKeypointScore?: number;
  /** Poses scoring below this are treated as "no person". Default `0.1`. */
  minPoseScore?: number;
  /** Mirror the input horizontally before detection. Default `false`. */
  flipHorizontal?: boolean;
}

const REQUIRED_PARTS = [
  "leftShoulder",
  "rightShoulder",
  "leftHip",
  "rightHip",
  "nose",
  "leftAnkle",
] as const;

type RequiredPart = (typeof REQUIRED_PARTS)[number];
type Point = { x: number; y: number };

/** Type guard that tells error results apart from successful ones. */
export function isErrorResult(value: unknown): value is ErrorResult {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { success?: unknown }).success === false
  );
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
    return failure("CAMERA_PLAYBACK_FAILED", `The camera stream could not be played${reason(cause)}`, cause);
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

/** Loads the PoseNet model. `config` is passed through to `posenet.load()`. */
export async function loadPosenet(
  config?: posenet.ModelConfig,
): Promise<posenet.PoseNet | ErrorResult> {
  try {
    return await posenet.load(config);
  } catch (cause) {
    return failure("MODEL_LOAD_FAILED", `Failed to load the PoseNet model${reason(cause)}`, cause);
  }
}

/**
 * Detects a single pose and measures shoulder width, hip width and height in pixels.
 * Returns an error instead of measurements when the person or a required keypoint
 * is not detected with enough confidence.
 */
export async function detectPose(
  input: PoseInput,
  net: posenet.PoseNet,
  options: DetectPoseOptions = {},
): Promise<PoseResult> {
  const { minKeypointScore = 0.5, minPoseScore = 0.1, flipHorizontal = false } = options;

  let pose: posenet.Pose;
  try {
    pose = await net.estimateSinglePose(input, { flipHorizontal });
  } catch (cause) {
    return failure("DETECTION_FAILED", `Pose detection failed${reason(cause)}`, cause);
  }

  const visible = new Map<string, Point>();
  for (const keypoint of pose.keypoints) {
    if (keypoint.score >= minKeypointScore) visible.set(keypoint.part, keypoint.position);
  }

  if (pose.score < minPoseScore || visible.size === 0) {
    return failure(
      "PERSON_NOT_DETECTED",
      "No person was detected. Make sure your whole body is in view and well lit.",
    );
  }

  const missing = REQUIRED_PARTS.filter((part) => !visible.has(part));
  if (missing.length > 0) {
    return failure(
      "KEYPOINTS_NOT_VISIBLE",
      `Could not clearly see: ${missing.map(humanize).join(", ")}. Step back so your whole body is in view.`,
    );
  }

  const at = (part: RequiredPart) => visible.get(part) as Point;
  return {
    shoulderWidth: distance(at("leftShoulder"), at("rightShoulder")),
    hipWidth: distance(at("leftHip"), at("rightHip")),
    height: distance(at("nose"), at("leftAnkle")),
  };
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
      finish(failure("CAMERA_ERROR", "The video element could not load the camera stream.", video.error));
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
  const name = typeof cause === "object" && cause !== null ? (cause as { name?: unknown }).name : undefined;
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

function failure(code: ErrorCode, message: string, cause?: unknown): ErrorResult {
  return cause === undefined ? { success: false, code, message } : { success: false, code, message, cause };
}

function reason(cause: unknown): string {
  return cause instanceof Error && cause.message ? `: ${cause.message}` : "";
}

function humanize(part: string): string {
  return part.replace(/([A-Z])/g, " $1").toLowerCase();
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
