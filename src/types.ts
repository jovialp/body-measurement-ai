/** A point in frame pixels. The origin is the top-left corner and `y` points down. */
export interface Point {
  x: number;
  y: number;
}

/** A pose landmark. `x` and `y` are normalized to `[0, 1]` by the frame width and height. */
export interface Landmark {
  x: number;
  y: number;
  /** Depth relative to the hips. Smaller values are closer to the camera. */
  z: number;
  /** Likelihood, from 0 to 1, that the landmark is inside the frame and not hidden. */
  visibility: number;
}

/** Anything a frame can be read from: video, image, canvas, `ImageBitmap`, `ImageData` or `VideoFrame`. */
export type FrameSource = TexImageSource;

export type LengthUnit = "cm" | "in";

export type Unit = LengthUnit | "px";

/** Names of the measurements this package can produce. */
export type MeasurementName =
  "height" | "shoulderWidth" | "chestWidth" | "waistWidth" | "hipWidth" | "inseam" | "armLength";

/**
 * How a measurement was obtained.
 * - `silhouette`: from the body segmentation mask.
 * - `landmarks`: from distances between pose landmarks.
 * - `estimated`: partly from typical body proportions, because part of the body couldn't be located precisely.
 */
export type MeasurementMethod = "silhouette" | "landmarks" | "estimated";

export interface Measurement {
  value: number;
  unit: Unit;
  /** Heuristic reliability score from 0 to 1. It is not a statistical probability. */
  confidence: number;
  method: MeasurementMethod;
}

export type BodyMeasurements = Partial<Record<MeasurementName, Measurement>>;

/** Machine-readable reason attached to every {@link ErrorResult}. */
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
  | "MEASURER_DISPOSED"
  | "FRAME_NOT_READY"
  | "DETECTION_FAILED"
  | "PERSON_NOT_DETECTED"
  | "KEYPOINTS_NOT_VISIBLE";

/** Returned instead of throwing when something expected goes wrong. */
export interface ErrorResult {
  success: false;
  code: ErrorCode;
  /** Human-readable explanation, safe to show to users. */
  message: string;
  /** The underlying error, when there is one. */
  cause?: unknown;
}

export interface MeasureSuccess {
  success: true;
  measurements: BodyMeasurements;
  /** Median confidence of the returned measurements. */
  confidence: number;
  /** The 33 detected pose landmarks. Look up indices with `LANDMARK`. */
  landmarks: Landmark[];
  /** Where each measurement was taken, as polylines in frame pixels. Useful for drawing overlays. */
  overlay: Partial<Record<MeasurementName, Point[]>>;
  frameWidth: number;
  frameHeight: number;
  timestampMs: number;
}

/** Narrow it with `result.success` or {@link isErrorResult}. */
export type MeasureResult = MeasureSuccess | ErrorResult;
