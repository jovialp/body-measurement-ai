/**
 * Body measurements from a camera, in the browser. {@link createBodyMeasurer} runs MediaPipe Pose
 * Landmarker on a video and measures every frame, {@link combineViews} turns front and side
 * captures into circumferences, and {@link recommendSize} maps the result onto a size chart.
 *
 * @module body-measurement-ai
 */
export { aggregateResults, type MeasurementSummary } from "./aggregate.js";
export { CM_PER_INCH } from "./calibration.js";
export { type CameraOptions, setupCamera, stopCamera } from "./camera.js";
export { combineViews, ellipsePerimeter } from "./circumference.js";
export { isErrorResult } from "./errors.js";
export { LANDMARK, type LandmarkName, POSE_CONNECTIONS } from "./landmarks.js";
export type { SilhouetteMask } from "./mask.js";
export { type AnalyzeOptions, analyzePose, type PoseFrame } from "./measure.js";
export {
  type BodyMeasurer,
  type BodyMeasurerOptions,
  type CaptureOptions,
  type CaptureResult,
  type CaptureSuccess,
  createBodyMeasurer,
  type MeasureOptions,
  type StartOptions,
} from "./measurer.js";
export {
  DEFAULT_WASM_BASE_URL,
  type Delegate,
  MEDIAPIPE_VERSION,
  POSE_MODEL_URLS,
  type PoseModel,
} from "./mediapipe.js";
export { SAMPLE_SIZE_CHART } from "./size-charts.js";
export {
  type DimensionFit,
  type Fit,
  recommendSize,
  type SizeChart,
  type SizeChartDimension,
  type SizeChartSize,
  type SizeRange,
  type SizeRecommendation,
  type SizeRecommendationOptions,
  type SizeRecommendationResult,
  validateSizeChart,
} from "./sizing.js";
export type * from "./types.js";
