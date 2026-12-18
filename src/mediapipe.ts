import type { PoseLandmarker } from "@mediapipe/tasks-vision";

/** The `@mediapipe/tasks-vision` version this package is built and tested against. */
export const MEDIAPIPE_VERSION = "1.4.0";

/**
 * Where the MediaPipe WebAssembly runtime is loaded from by default. Pinned to
 * {@link MEDIAPIPE_VERSION} because the runtime must match the JavaScript package exactly.
 */
export const DEFAULT_WASM_BASE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;

/** Pose Landmarker model variants: `lite` is fastest, `heavy` is most accurate. */
export type PoseModel = "lite" | "full" | "heavy";

export type Delegate = "GPU" | "CPU";

const MODEL_BASE_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker";

/** Default download URLs of the Pose Landmarker models (float16, version 1). */
export const POSE_MODEL_URLS: Readonly<Record<PoseModel, string>> = {
  lite: `${MODEL_BASE_URL}/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
  full: `${MODEL_BASE_URL}/pose_landmarker_full/float16/1/pose_landmarker_full.task`,
  heavy: `${MODEL_BASE_URL}/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task`,
};

export interface LandmarkerConfig {
  wasmBaseUrl: string;
  modelAssetPath: string;
  delegate: Delegate;
  segmentation: boolean;
  minPoseDetectionConfidence: number;
  minPosePresenceConfidence: number;
  minTrackingConfidence: number;
}

/**
 * Loads the MediaPipe runtime and model. `@mediapipe/tasks-vision` is imported lazily, so
 * importing this package doesn't load it (and stays safe during server-side rendering).
 * The GPU delegate falls back to the CPU when WebGL isn't available.
 */
export async function createPoseLandmarker(
  config: LandmarkerConfig,
): Promise<{ landmarker: PoseLandmarker; delegate: Delegate }> {
  const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks(config.wasmBaseUrl);
  const create = (delegate: Delegate) =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: config.modelAssetPath, delegate },
      runningMode: "VIDEO",
      numPoses: 1,
      minPoseDetectionConfidence: config.minPoseDetectionConfidence,
      minPosePresenceConfidence: config.minPosePresenceConfidence,
      minTrackingConfidence: config.minTrackingConfidence,
      outputSegmentationMasks: config.segmentation,
    });

  if (config.delegate === "CPU") return { landmarker: await create("CPU"), delegate: "CPU" };
  try {
    return { landmarker: await create("GPU"), delegate: "GPU" };
  } catch {
    return { landmarker: await create("CPU"), delegate: "CPU" };
  }
}
