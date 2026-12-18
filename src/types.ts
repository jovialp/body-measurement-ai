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

/** Which way the person faces the camera. Side views measure body depths instead of widths. */
export type View = "front" | "side";

/** Names of the measurements this package can produce. */
export type MeasurementName =
  | "height"
  | "shoulderWidth"
  | "chestWidth"
  | "waistWidth"
  | "hipWidth"
  | "inseam"
  | "armLength"
  | "chestDepth"
  | "waistDepth"
  | "hipDepth"
  | "chestCircumference"
  | "waistCircumference"
  | "hipCircumference";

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

/**
 * Advice on how the person or the camera should change, so a frame can be measured well.
 * - `FULL_BODY_NOT_VISIBLE`: the head or the feet aren't in the frame.
 * - `STEP_BACK`: the body touches the edge of the frame.
 * - `STEP_CLOSER`: the body is too small in the frame for precise measurements.
 * - `FACE_CAMERA` / `TURN_SIDEWAYS`: the person doesn't face the way the requested view needs.
 * - `ARMS_AWAY_FROM_BODY`: the arms touch the torso, which distorts the widths.
 * - `STAND_FEET_APART`: the legs touch, so the inseam can't be measured.
 * - `STAND_STRAIGHT`: the torso leans to one side, the knees are bent or the legs are spread wide.
 * - `HOLD_STILL`: the measurements vary too much between frames.
 * - `CHECK_HEIGHT`: the entered height is implausible or doesn't match what the camera sees.
 */
export type GuidanceCode =
  | "FULL_BODY_NOT_VISIBLE"
  | "STEP_BACK"
  | "STEP_CLOSER"
  | "FACE_CAMERA"
  | "TURN_SIDEWAYS"
  | "ARMS_AWAY_FROM_BODY"
  | "STAND_FEET_APART"
  | "STAND_STRAIGHT"
  | "HOLD_STILL"
  | "CHECK_HEIGHT";

/**
 * How frame pixels are converted to centimetres.
 * - `auto` (default): from the user's height when it's given, otherwise from MediaPipe's metric
 *   world landmarks. When both are available, the world landmarks cross-check the entered height.
 * - `user-height`: from the user's height. Needs the whole body in view.
 * - `world-landmarks`: from MediaPipe's metric world landmarks. No input needed, but approximate.
 * - `reference-object`: from an object of known length in the frame, such as a bank card
 *   (8.56 cm wide). `from` and `to` are its ends in frame pixels. Hold it at the same distance from
 *   the camera as the body.
 * - `none`: keep pixels.
 */
export type Calibration =
  | { method?: "auto"; userHeightCm?: number }
  | { method: "user-height"; userHeightCm: number }
  | { method: "world-landmarks" }
  | { method: "reference-object"; from: Point; to: Point; lengthCm: number }
  | { method: "none" };

export type CalibrationMethod = "user-height" | "world-landmarks" | "reference-object" | "none";

/** How a result was calibrated. `method` is `"none"` when the requested calibration wasn't possible. */
export interface CalibrationInfo {
  method: CalibrationMethod;
  /** Centimetres per frame pixel. Missing when uncalibrated. */
  cmPerPixel?: number;
  /** Heuristic reliability of the scale, from 0 to 1. */
  confidence: number;
}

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
  | "KEYPOINTS_NOT_VISIBLE"
  | "CAPTURE_TIMEOUT"
  | "CAPTURE_UNSTABLE"
  | "CAPTURE_ABORTED"
  | "MEASURER_NOT_READY"
  | "INVALID_SIZE_CHART"
  | "MEASUREMENTS_NOT_CALIBRATED"
  | "NO_MATCHING_MEASUREMENTS";

/** Returned instead of throwing when something expected goes wrong. */
export interface ErrorResult {
  success: false;
  code: ErrorCode;
  /** Human-readable explanation, safe to show to users. */
  message: string;
  /** The underlying error, when there is one. */
  cause?: unknown;
  /** What the person can change to fix the problem, when known. */
  guidance?: GuidanceCode[];
}

export interface MeasureSuccess {
  success: true;
  /** The view the measurements assume. */
  view: View;
  measurements: BodyMeasurements;
  /** Median confidence of the returned measurements. */
  confidence: number;
  calibration: CalibrationInfo;
  /** Suggestions for a better measurement. Empty when the pose and framing look good. */
  guidance: GuidanceCode[];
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
