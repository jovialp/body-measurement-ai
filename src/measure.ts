import { failure } from "./errors.js";
import { clamp, distance, lerp, median, midpoint } from "./geometry.js";
import { LANDMARK as L } from "./landmarks.js";
import { MaskSampler, type SilhouetteMask } from "./mask.js";
import type {
  BodyMeasurements,
  Landmark,
  MeasureResult,
  MeasurementMethod,
  MeasurementName,
  Point,
} from "./types.js";

/** One analysed frame: the detected pose plus, optionally, the person-segmentation mask. */
export interface PoseFrame {
  /** Frame width in pixels. */
  width: number;
  /** Frame height in pixels. */
  height: number;
  /** The 33 pose landmarks, normalized to the frame size. */
  landmarks: readonly Landmark[];
  /** The same landmarks in metres, with the origin between the hips. */
  worldLandmarks?: readonly Landmark[];
  /** Person segmentation. Needed for torso widths, inseam and the most accurate height. */
  mask?: SilhouetteMask;
  timestampMs?: number;
}

export interface AnalyzeOptions {
  /** Landmarks less visible than this are ignored. Default `0.5`. */
  minLandmarkVisibility?: number;
}

// Torso widths are measured in bands along the shoulder-to-hip line (0 = shoulders, 1 = hips).
// Typical adult proportions put the chest at ~0.3, the natural waist at ~0.65 and the widest
// part of the hips just below the hip joints.
const CHEST_BAND = [0.25, 0.35] as const;
const WAIST_BAND = [0.5, 0.8] as const;
const HIP_BAND = [0.85, 1.15] as const;
const BAND_ROWS = 15;
const MIN_BAND_ROWS = 5;
const SPIKE_TOLERANCE = 0.05;

// Eye-to-crown distance as a multiple of the eye-to-mouth distance (adult head proportions).
const CROWN_FROM_EYES = 1.85;
// The ankle joint sits at roughly 4% of body height above the floor.
const ANKLE_HEIGHT_RATIO = 0.042;

const ESTIMATE_PENALTY = 0.6;
const ARMS_OVERLAP_PENALTY = 0.3;

interface RawMeasurement {
  value: number;
  confidence: number;
  method: MeasurementMethod;
  overlay: Point[];
}

interface Estimate {
  y: number;
  confidence: number;
  estimated: boolean;
}

/**
 * Turns one detected pose (and optional segmentation mask) into body measurements in frame
 * pixels. This is the model-independent core of the package: `createBodyMeasurer()` runs
 * MediaPipe and passes each result through it.
 */
export function analyzePose(frame: PoseFrame, options: AnalyzeOptions = {}): MeasureResult {
  const minVisibility = options.minLandmarkVisibility ?? 0.5;
  const { width, height, landmarks } = frame;

  if (landmarks.length < 33) {
    return failure(
      "PERSON_NOT_DETECTED",
      "No person was detected. Make sure your whole body is in view and well lit.",
    );
  }

  const at = (i: number): Point => ({ x: landmarks[i].x * width, y: landmarks[i].y * height });
  const visibility = (i: number): number => {
    const v = landmarks[i].visibility;
    return Number.isFinite(v) ? v : 0;
  };
  const seen = (...ids: number[]) => ids.every((i) => visibility(i) >= minVisibility);
  const minVisibilityOf = (...ids: number[]) => Math.min(...ids.map(visibility));

  if (!seen(L.leftShoulder, L.rightShoulder, L.leftHip, L.rightHip)) {
    return failure(
      "KEYPOINTS_NOT_VISIBLE",
      "Your shoulders and hips must be visible. Face the camera and step back so your whole body is in view.",
    );
  }

  const leftShoulder = at(L.leftShoulder);
  const rightShoulder = at(L.rightShoulder);
  const shoulders = midpoint(leftShoulder, rightShoulder);
  const hips = midpoint(at(L.leftHip), at(L.rightHip));
  const torso = distance(shoulders, hips);
  if (torso < 1) {
    return failure("KEYPOINTS_NOT_VISIBLE", "The torso is too small to measure. Step closer.");
  }

  const raw: Partial<Record<MeasurementName, RawMeasurement>> = {};
  const shoulderWidth = distance(leftShoulder, rightShoulder);
  raw.shoulderWidth = {
    value: shoulderWidth,
    confidence: minVisibilityOf(L.leftShoulder, L.rightShoulder),
    method: "landmarks",
    overlay: [rightShoulder, leftShoulder],
  };

  const sampler = frame.mask ? new MaskSampler(frame.mask, width, height) : undefined;

  // Height: crown of the head to the floor.
  const crown = findCrown();
  const floor = findFloor(crown);
  if (crown && floor && floor.y > crown.y && floor.y - crown.y > 2 * torso) {
    raw.height = {
      value: floor.y - crown.y,
      confidence: Math.min(crown.confidence, floor.confidence),
      method: crown.estimated || floor.estimated ? "estimated" : "silhouette",
      overlay: [
        { x: crown.x, y: crown.y },
        { x: crown.x, y: floor.y },
      ],
    };
  }

  if (sampler) {
    const arms = [
      [L.leftShoulder, L.leftElbow, L.leftWrist, L.leftIndex],
      [L.rightShoulder, L.rightElbow, L.rightWrist, L.rightIndex],
    ].map((ids) => ids.filter((i) => seen(i)).map(at));

    let crotchY: number | undefined;
    if (floor && !floor.estimated) {
      const start = floor.y - 0.03 * torso;
      const found = [-1, 0, 1]
        .map((dx) => sampler.firstInsideAbove(hips.x + dx, start, hips.y))
        .filter((y): y is number => y !== null);
      if (found.length >= 2) {
        crotchY = median(found);
        if (floor.y - crotchY > 0.5 * torso) {
          raw.inseam = {
            value: floor.y - crotchY,
            confidence: Math.min(floor.confidence, minVisibilityOf(L.leftHip, L.rightHip)),
            method: "silhouette",
            overlay: [
              { x: hips.x, y: crotchY },
              { x: hips.x, y: floor.y },
            ],
          };
        }
      }
    }

    const torsoConfidence = minVisibilityOf(L.leftShoulder, L.rightShoulder, L.leftHip, L.rightHip);
    const widths: Array<[MeasurementName, readonly [number, number], "median" | "min" | "max"]> = [
      ["chestWidth", CHEST_BAND, "median"],
      ["waistWidth", WAIST_BAND, "min"],
      ["hipWidth", HIP_BAND, "max"],
    ];
    for (const [name, band, pick] of widths) {
      const result = torsoWidth(sampler, shoulders, hips, band, pick, 1.5 * shoulderWidth, crotchY);
      if (!result) continue;
      const overlapsArm = arms.some((arm) => crossesSpan(arm, result.y, result.left, result.right));
      raw[name] = {
        value: result.width,
        confidence: torsoConfidence * result.coverage * (overlapsArm ? ARMS_OVERLAP_PENALTY : 1),
        method: "silhouette",
        overlay: [
          { x: result.left, y: result.y },
          { x: result.right, y: result.y },
        ],
      };
    }
  }

  // Arm length: shoulder to elbow to wrist, averaged over the visible arms.
  const arms = [
    [L.leftShoulder, L.leftElbow, L.leftWrist],
    [L.rightShoulder, L.rightElbow, L.rightWrist],
  ]
    .filter((ids) => seen(...ids))
    .map((ids) => {
      const [s, e, w] = ids.map(at);
      return {
        value: distance(s, e) + distance(e, w),
        confidence: minVisibilityOf(...ids),
        overlay: [s, e, w],
      };
    });
  if (arms.length > 0) {
    const total = arms.reduce((sum, arm) => sum + arm.confidence, 0);
    const best = arms.reduce((a, b) => (b.confidence > a.confidence ? b : a));
    raw.armLength = {
      value: arms.reduce((sum, arm) => sum + arm.value * arm.confidence, 0) / total,
      confidence: total / arms.length,
      method: "landmarks",
      overlay: best.overlay,
    };
  }

  const measurements: BodyMeasurements = {};
  const overlay: Partial<Record<MeasurementName, Point[]>> = {};
  for (const name of Object.keys(raw) as MeasurementName[]) {
    const m = raw[name] as RawMeasurement;
    measurements[name] = {
      value: m.value,
      unit: "px",
      confidence: clamp(m.confidence, 0, 1),
      method: m.method,
    };
    overlay[name] = m.overlay;
  }

  return {
    success: true,
    measurements,
    confidence: median(Object.values(measurements).map((m) => m.confidence)),
    landmarks: landmarks.map(({ x, y, z, visibility: v }) => ({ x, y, z, visibility: v })),
    overlay,
    frameWidth: width,
    frameHeight: height,
    timestampMs: frame.timestampMs ?? 0,
  };

  function findCrown(): (Estimate & { x: number }) | null {
    const eyesSeen = seen(L.leftEye, L.rightEye);
    if (!eyesSeen && !seen(L.nose)) return null;
    const eyeY = eyesSeen ? (at(L.leftEye).y + at(L.rightEye).y) / 2 : at(L.nose).y;
    const earsSeen = seen(L.leftEar, L.rightEar);
    const headX = earsSeen
      ? midpoint(at(L.leftEar), at(L.rightEar)).x
      : seen(L.nose)
        ? at(L.nose).x
        : shoulders.x;
    const halfHead = earsSeen ? 0.6 * distance(at(L.leftEar), at(L.rightEar)) : 0.3 * shoulderWidth;
    const confidence = eyesSeen ? minVisibilityOf(L.leftEye, L.rightEye) : visibility(L.nose);

    const top = sampler?.topEdge(eyeY, headX - halfHead, headX + halfHead) ?? null;
    if (top !== null) return { x: headX, y: top, confidence, estimated: false };

    if (eyesSeen && seen(L.mouthLeft, L.mouthRight)) {
      const mouthY = (at(L.mouthLeft).y + at(L.mouthRight).y) / 2;
      const y = eyeY - CROWN_FROM_EYES * (mouthY - eyeY);
      if (mouthY > eyeY && y >= 0) {
        return { x: headX, y, confidence: confidence * ESTIMATE_PENALTY, estimated: true };
      }
    }
    return null;
  }

  function findFloor(crown: Estimate | null): Estimate | null {
    const feet = [L.leftHeel, L.rightHeel, L.leftFootIndex, L.rightFootIndex].filter((i) =>
      seen(i),
    );
    if (feet.length > 0) {
      const y = Math.max(...feet.map((i) => at(i).y));
      if (y > height) return null;
      const confidence = feet.reduce((sum, i) => sum + visibility(i), 0) / feet.length;
      return { y, confidence, estimated: false };
    }
    const ankles = [L.leftAnkle, L.rightAnkle].filter((i) => seen(i));
    if (ankles.length === 0 || !crown) return null;
    const ankleY = Math.max(...ankles.map((i) => at(i).y));
    const y = ankleY + (ANKLE_HEIGHT_RATIO / (1 - ANKLE_HEIGHT_RATIO)) * (ankleY - crown.y);
    if (y > height) return null;
    const confidence = Math.max(...ankles.map(visibility)) * ESTIMATE_PENALTY;
    return { y, confidence, estimated: true };
  }
}

interface WidthSample {
  width: number;
  left: number;
  right: number;
  y: number;
}

function torsoWidth(
  sampler: MaskSampler,
  shoulders: Point,
  hips: Point,
  band: readonly [number, number],
  pick: "median" | "min" | "max",
  maxHalfWidth: number,
  stopY: number | undefined,
): (WidthSample & { coverage: number }) | null {
  const samples: WidthSample[] = [];
  let rows = 0;
  for (let i = 0; i < BAND_ROWS; i++) {
    const center = lerp(shoulders, hips, band[0] + ((band[1] - band[0]) * i) / (BAND_ROWS - 1));
    if (stopY !== undefined && center.y >= stopY) break;
    rows++;
    const span = sampler.rowSpan(center.y, center.x, maxHalfWidth);
    if (span) samples.push({ width: span.right - span.left, ...span, y: center.y });
  }
  if (samples.length < MIN_BAND_ROWS) return null;

  // Drop single-row segmentation glitches: rows that differ from their local median by more
  // than SPIKE_TOLERANCE. (Smoothing instead would bias the min/max picks at sharp extremes.)
  const widths = samples.map((s) => s.width);
  const valid = samples.filter((sample, i) => {
    const local = median(widths.slice(Math.max(0, i - 1), i + 2));
    return Math.abs(sample.width - local) <= SPIKE_TOLERANCE * local;
  });
  if (valid.length < MIN_BAND_ROWS) return null;

  const sorted = [...valid].sort((a, b) => a.width - b.width);
  const picked =
    pick === "min"
      ? sorted[0]
      : pick === "max"
        ? sorted[sorted.length - 1]
        : sorted[Math.floor(sorted.length / 2)];
  return { ...picked, coverage: valid.length / rows };
}

/** Whether a polyline crosses the horizontal span `[left, right]` at height `y`. */
function crossesSpan(polyline: Point[], y: number, left: number, right: number): boolean {
  for (let i = 1; i < polyline.length; i++) {
    const a = polyline[i - 1];
    const b = polyline[i];
    if (a.y === b.y || y < Math.min(a.y, b.y) || y > Math.max(a.y, b.y)) continue;
    const x = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
    if (x >= left && x <= right) return true;
  }
  return false;
}
