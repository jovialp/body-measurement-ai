import type {
  Landmark as MediaPipeLandmark,
  PoseLandmarker,
  PoseLandmarkerResult,
} from "@mediapipe/tasks-vision";
import { aggregateResults, type MeasurementSummary } from "./aggregate.js";
import { failure, reason } from "./errors.js";
import { type AnalyzeOptions, analyzePose } from "./measure.js";
import {
  createPoseLandmarker,
  DEFAULT_WASM_BASE_URL,
  type Delegate,
  POSE_MODEL_URLS,
  type PoseModel,
} from "./mediapipe.js";
import type {
  Calibration,
  ErrorResult,
  FrameSource,
  GuidanceCode,
  Landmark,
  MeasureResult,
  MeasureSuccess,
  View,
} from "./types.js";

export interface BodyMeasurerOptions extends AnalyzeOptions {
  /** Model variant. Default `"full"`. Ignored when `modelAssetPath` is set. */
  model?: PoseModel;
  /** URL of a `.task` model file, e.g. a self-hosted copy. */
  modelAssetPath?: string;
  /** URL of the folder holding the MediaPipe `.wasm` and loader files. Default: jsDelivr. */
  wasmBaseUrl?: string;
  /** Default `"GPU"`, which falls back to `"CPU"` when WebGL isn't available. */
  delegate?: Delegate;
  /**
   * Run person segmentation. Needed for torso widths and depths, circumferences, inseam and the
   * most accurate height. Default `true`.
   */
  segmentation?: boolean;
  /** Minimum confidence for a pose to be detected. Default `0.5`. */
  minPoseDetectionConfidence?: number;
  /** Minimum confidence that a pose is still present. Default `0.5`. */
  minPosePresenceConfidence?: number;
  /** Minimum confidence to keep tracking a pose between frames. Default `0.5`. */
  minTrackingConfidence?: number;
}

export interface StartOptions {
  /** Minimum time between measurements. Default `0`, which measures every new video frame. */
  minIntervalMs?: number;
  /** Which way the person faces. Defaults to the measurer's `view`. */
  view?: View;
}

export interface MeasureOptions {
  /** Which way the person faces. Defaults to the measurer's `view`. */
  view?: View;
}

export interface CaptureOptions {
  /** Which way the person faces. Defaults to the measurer's `view`. */
  view?: View;
  /** Number of consecutive good frames to combine. Default `30`. */
  frames?: number;
  /** Maximum variation (standard deviation / mean) allowed for each measurement. Default `0.05`. */
  maxVariation?: number;
  /** Give up after this long. Default `15000` ms. */
  timeoutMs?: number;
  /** Minimum time between measured frames. Default `0`. */
  minIntervalMs?: number;
  /** Aborting ends the capture with `CAPTURE_ABORTED`. */
  signal?: AbortSignal;
  /** Called with every frame's result, for live feedback such as guidance messages. */
  onFrame?: (result: MeasureResult) => void;
}

export interface CaptureSuccess extends MeasurementSummary {
  success: true;
  view: View;
}

export type CaptureResult = CaptureSuccess | ErrorResult;

export interface BodyMeasurer {
  /** The delegate in use. `"CPU"` if the GPU was requested but unavailable. */
  readonly delegate: Delegate;
  /**
   * Measures one frame. Runs synchronously on the calling thread.
   * Timestamps must increase between calls; by default `performance.now()` is used.
   */
  measure(frame: FrameSource, timestampMs?: number, options?: MeasureOptions): MeasureResult;
  /** Measures every new frame of `video` until `stop()` is called. */
  start(
    video: HTMLVideoElement,
    onResult: (result: MeasureResult) => void,
    options?: StartOptions,
  ): void;
  /**
   * Measures `video` until enough consecutive frames show a good pose and agree with each other,
   * then resolves with their combined measurements. Stops a running `start()` loop first.
   */
  capture(video: HTMLVideoElement, options?: CaptureOptions): Promise<CaptureResult>;
  /** Changes the calibration, for example once the user has entered their height. */
  setCalibration(calibration: Calibration): void;
  /** Stops a `start()` loop or an ongoing `capture()` (which resolves with `CAPTURE_ABORTED`). */
  stop(): void;
  /** Stops measuring and releases the model. The measurer can't be used afterwards. */
  dispose(): void;
}

// Frames with these guidance codes are too unreliable to be used by capture().
const BLOCKING_GUIDANCE: ReadonlySet<GuidanceCode> = new Set<GuidanceCode>([
  "FULL_BODY_NOT_VISIBLE",
  "STEP_BACK",
  "FACE_CAMERA",
  "TURN_SIDEWAYS",
  "ARMS_AWAY_FROM_BODY",
  "STAND_STRAIGHT",
]);

/** Loads the pose model and resolves with a {@link BodyMeasurer}, or with a `MODEL_LOAD_FAILED` error. */
export async function createBodyMeasurer(
  options: BodyMeasurerOptions = {},
): Promise<BodyMeasurer | ErrorResult> {
  try {
    const { landmarker, delegate } = await createPoseLandmarker({
      wasmBaseUrl: options.wasmBaseUrl ?? DEFAULT_WASM_BASE_URL,
      modelAssetPath: options.modelAssetPath ?? POSE_MODEL_URLS[options.model ?? "full"],
      delegate: options.delegate ?? "GPU",
      segmentation: options.segmentation ?? true,
      minPoseDetectionConfidence: options.minPoseDetectionConfidence ?? 0.5,
      minPosePresenceConfidence: options.minPosePresenceConfidence ?? 0.5,
      minTrackingConfidence: options.minTrackingConfidence ?? 0.5,
    });
    const { minLandmarkVisibility, view, calibration, unit } = options;
    return new MediaPipeBodyMeasurer(landmarker, delegate, {
      minLandmarkVisibility,
      view,
      calibration,
      unit,
    });
  } catch (cause) {
    return failure("MODEL_LOAD_FAILED", `Failed to load the pose model${reason(cause)}`, cause);
  }
}

class MediaPipeBodyMeasurer implements BodyMeasurer {
  private lastTimestamp = -1;
  private disposed = false;
  private stopCurrent: (() => void) | undefined;

  constructor(
    private readonly landmarker: PoseLandmarker,
    readonly delegate: Delegate,
    private analyzeOptions: AnalyzeOptions,
  ) {}

  measure(
    frame: FrameSource,
    timestampMs: number = performance.now(),
    options: MeasureOptions = {},
  ): MeasureResult {
    return this.measureWith(frame, timestampMs, this.withView(options.view));
  }

  start(
    video: HTMLVideoElement,
    onResult: (result: MeasureResult) => void,
    options: StartOptions = {},
  ): void {
    this.stop();
    this.stopCurrent = this.loop(video, options.minIntervalMs ?? 0, options.view, onResult);
  }

  capture(video: HTMLVideoElement, options: CaptureOptions = {}): Promise<CaptureResult> {
    const {
      frames = 30,
      maxVariation = 0.05,
      timeoutMs = 15000,
      minIntervalMs = 0,
      signal,
      onFrame,
    } = options;
    const view = options.view ?? this.analyzeOptions.view ?? "front";
    this.stop();
    if (this.disposed) return Promise.resolve(disposed());
    if (signal?.aborted) return Promise.resolve(captureAborted());

    return new Promise((resolve) => {
      const recent: MeasureSuccess[] = [];
      let guidance: GuidanceCode[] = [];
      let done = false;

      const finish = (result: CaptureResult) => {
        if (done) return;
        done = true;
        stopFrames();
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        if (this.stopCurrent === abort) this.stopCurrent = undefined;
        resolve(result);
      };
      const abort = () => finish(captureAborted());

      const stopFrames = this.loop(video, minIntervalMs, view, (result) => {
        onFrame?.(result);
        guidance = result.guidance ?? [];
        if (!result.success || result.guidance.some((code) => BLOCKING_GUIDANCE.has(code))) return;
        recent.push(result);
        if (recent.length > frames) recent.shift();
        if (recent.length < frames) return;
        const summary = aggregateResults(recent);
        if (Object.values(summary.variation).every((cv) => cv <= maxVariation)) {
          finish({ success: true, view, ...summary });
        }
      });
      const timer = setTimeout(() => {
        finish(
          recent.length >= Math.ceil(frames / 2)
            ? failure(
                "CAPTURE_UNSTABLE",
                "The measurements kept changing. Hold still and try again.",
                undefined,
                ["HOLD_STILL"],
              )
            : failure(
                "CAPTURE_TIMEOUT",
                "Not enough clear frames were captured in time.",
                undefined,
                guidance,
              ),
        );
      }, timeoutMs);

      signal?.addEventListener("abort", abort);
      this.stopCurrent = abort;
    });
  }

  setCalibration(calibration: Calibration): void {
    this.analyzeOptions = { ...this.analyzeOptions, calibration };
  }

  stop(): void {
    const stop = this.stopCurrent;
    this.stopCurrent = undefined;
    stop?.();
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.landmarker.close();
  }

  /** Measures each new frame of `video` and returns a function that stops the loop. */
  private loop(
    video: HTMLVideoElement,
    minInterval: number,
    view: View | undefined,
    onResult: (result: MeasureResult) => void,
  ): () => void {
    const videoFrames = typeof video.requestVideoFrameCallback === "function";
    let active = true;
    let handle = 0;
    let lastRun = Number.NEGATIVE_INFINITY;
    let lastTime = -1;

    const schedule = () => {
      handle = videoFrames ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    };
    const tick = (now: number) => {
      if (!active) return;
      schedule();
      // Without requestVideoFrameCallback, skip animation frames that show the same video frame.
      if (now - lastRun < minInterval || (!videoFrames && video.currentTime === lastTime)) return;
      lastRun = now;
      lastTime = video.currentTime;
      // Read the options on every frame so setCalibration() applies immediately.
      onResult(this.measureWith(video, now, this.withView(view)));
    };

    schedule();
    return () => {
      active = false;
      if (videoFrames) video.cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
    };
  }

  private withView(view: View | undefined): AnalyzeOptions {
    return view ? { ...this.analyzeOptions, view } : this.analyzeOptions;
  }

  private measureWith(
    frame: FrameSource,
    timestampMs: number,
    options: AnalyzeOptions,
  ): MeasureResult {
    if (this.disposed) return disposed();
    const size = frameSize(frame);
    if (!size) {
      return failure(
        "FRAME_NOT_READY",
        "The frame has no image data yet. Wait until the video is playing.",
      );
    }
    // MediaPipe rejects timestamps that don't increase.
    const timestamp = Math.max(Math.round(timestampMs), this.lastTimestamp + 1);
    this.lastTimestamp = timestamp;

    let result: MeasureResult | undefined;
    try {
      // The callback form avoids copying the segmentation mask, which is only valid inside it.
      this.landmarker.detectForVideo(frame, timestamp, (output) => {
        result = analyzeOutput(output, size.width, size.height, timestamp, options);
      });
    } catch (cause) {
      return failure("DETECTION_FAILED", `Pose detection failed${reason(cause)}`, cause);
    }
    return result ?? failure("DETECTION_FAILED", "Pose detection returned no result.");
  }
}

function analyzeOutput(
  output: PoseLandmarkerResult,
  width: number,
  height: number,
  timestamp: number,
  options: AnalyzeOptions,
): MeasureResult {
  const landmarks = output.landmarks[0];
  if (!landmarks || landmarks.length === 0) {
    return failure(
      "PERSON_NOT_DETECTED",
      "No person was detected. Make sure your whole body is in view and well lit.",
    );
  }
  const taskMask = output.segmentationMasks?.[0];
  // With the GPU delegate the mask is a texture owned by the task. Reading it directly returns
  // zeros in tasks-vision 1.4.0 (glReadPixels "invalid format and type combination"); reading
  // a clone works.
  const clone = taskMask && !taskMask.hasFloat32Array() ? taskMask.clone() : undefined;
  const mask = clone ?? taskMask;
  try {
    return analyzePose(
      {
        width,
        height,
        landmarks: landmarks.map(toLandmark),
        worldLandmarks: output.worldLandmarks[0]?.map(toLandmark),
        mask: mask && { data: mask.getAsFloat32Array(), width: mask.width, height: mask.height },
        timestampMs: timestamp,
      },
      options,
    );
  } finally {
    clone?.close();
  }
}

function disposed(): ErrorResult {
  return failure("MEASURER_DISPOSED", "This measurer has been disposed. Create a new one.");
}

function captureAborted(): ErrorResult {
  return failure("CAPTURE_ABORTED", "The capture was stopped before it finished.");
}

function toLandmark(landmark: MediaPipeLandmark): Landmark {
  const { x, y, z, visibility, presence } = landmark;
  return { x, y, z, visibility: Math.min(visibility ?? 0, presence ?? 1) };
}

function frameSize(frame: FrameSource): { width: number; height: number } | null {
  let width: number;
  let height: number;
  if ("videoWidth" in frame) {
    if (frame.readyState < 2) return null;
    width = frame.videoWidth;
    height = frame.videoHeight;
  } else if ("naturalWidth" in frame) {
    if (!frame.complete) return null;
    width = frame.naturalWidth;
    height = frame.naturalHeight;
  } else if ("displayWidth" in frame) {
    width = frame.displayWidth;
    height = frame.displayHeight;
  } else {
    width = frame.width;
    height = frame.height;
  }
  return width > 0 && height > 0 ? { width, height } : null;
}
