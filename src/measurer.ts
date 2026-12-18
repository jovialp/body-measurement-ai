import type {
  Landmark as MediaPipeLandmark,
  PoseLandmarker,
  PoseLandmarkerResult,
} from "@mediapipe/tasks-vision";
import { failure, reason } from "./errors.js";
import { type AnalyzeOptions, analyzePose } from "./measure.js";
import {
  createPoseLandmarker,
  DEFAULT_WASM_BASE_URL,
  type Delegate,
  POSE_MODEL_URLS,
  type PoseModel,
} from "./mediapipe.js";
import type { ErrorResult, FrameSource, Landmark, MeasureResult } from "./types.js";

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
   * Run person segmentation. Needed for chest, waist and hip widths, inseam and the most
   * accurate height. Default `true`.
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
}

export interface BodyMeasurer {
  /** The delegate in use. `"CPU"` if the GPU was requested but unavailable. */
  readonly delegate: Delegate;
  /**
   * Measures one frame. Runs synchronously on the calling thread.
   * Timestamps must increase between calls; by default `performance.now()` is used.
   */
  measure(frame: FrameSource, timestampMs?: number): MeasureResult;
  /** Measures every new frame of `video` until `stop()` is called. */
  start(
    video: HTMLVideoElement,
    onResult: (result: MeasureResult) => void,
    options?: StartOptions,
  ): void;
  stop(): void;
  /** Stops measuring and releases the model. The measurer can't be used afterwards. */
  dispose(): void;
}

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
    return new MediaPipeBodyMeasurer(landmarker, delegate, {
      minLandmarkVisibility: options.minLandmarkVisibility,
    });
  } catch (cause) {
    return failure("MODEL_LOAD_FAILED", `Failed to load the pose model${reason(cause)}`, cause);
  }
}

class MediaPipeBodyMeasurer implements BodyMeasurer {
  private lastTimestamp = -1;
  private disposed = false;
  private stopLoop: (() => void) | undefined;

  constructor(
    private readonly landmarker: PoseLandmarker,
    readonly delegate: Delegate,
    private readonly analyzeOptions: AnalyzeOptions,
  ) {}

  measure(frame: FrameSource, timestampMs: number = performance.now()): MeasureResult {
    if (this.disposed) {
      return failure("MEASURER_DISPOSED", "This measurer has been disposed. Create a new one.");
    }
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
        result = this.analyze(output, size.width, size.height, timestamp);
      });
    } catch (cause) {
      return failure("DETECTION_FAILED", `Pose detection failed${reason(cause)}`, cause);
    }
    return result ?? failure("DETECTION_FAILED", "Pose detection returned no result.");
  }

  start(
    video: HTMLVideoElement,
    onResult: (result: MeasureResult) => void,
    options: StartOptions = {},
  ): void {
    this.stop();
    const minInterval = options.minIntervalMs ?? 0;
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
      onResult(this.measure(video, now));
    };

    this.stopLoop = () => {
      active = false;
      if (videoFrames) video.cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
    };
    schedule();
  }

  stop(): void {
    this.stopLoop?.();
    this.stopLoop = undefined;
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.landmarker.close();
  }

  private analyze(
    output: PoseLandmarkerResult,
    width: number,
    height: number,
    timestamp: number,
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
        this.analyzeOptions,
      );
    } finally {
      clone?.close();
    }
  }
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
