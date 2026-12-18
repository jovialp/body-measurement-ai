import { distance, median } from "./geometry.js";
import { LANDMARK as L } from "./landmarks.js";
import type { Calibration, CalibrationInfo, GuidanceCode, Landmark, LengthUnit } from "./types.js";

export const CM_PER_INCH = 2.54;

/** Heights outside this range are treated as input mistakes. */
const PLAUSIBLE_HEIGHT_CM = [50, 250] as const;
// World landmarks come from a learned body model, so their scale is only approximate.
const WORLD_CONFIDENCE = 0.6;
const REFERENCE_CONFIDENCE = 0.8;
// Entered heights that differ more than this from the world-landmark estimate get CHECK_HEIGHT.
const HEIGHT_MISMATCH = 0.25;
// Segments pointing towards the camera by more than this (|dz| / length) are foreshortened.
const MAX_DEPTH_SLOPE = 0.35;

const SCALE_SEGMENTS: ReadonlyArray<readonly [number, number]> = [
  [L.leftShoulder, L.rightShoulder],
  [L.leftHip, L.rightHip],
  [L.leftShoulder, L.leftHip],
  [L.rightShoulder, L.rightHip],
  [L.leftShoulder, L.leftElbow],
  [L.rightShoulder, L.rightElbow],
  [L.leftElbow, L.leftWrist],
  [L.rightElbow, L.rightWrist],
  [L.leftHip, L.leftKnee],
  [L.rightHip, L.rightKnee],
  [L.leftKnee, L.leftAnkle],
  [L.rightKnee, L.rightAnkle],
];

export function cmToUnit(cm: number, unit: LengthUnit): number {
  return unit === "in" ? cm / CM_PER_INCH : cm;
}

/**
 * Centimetres per frame pixel, read from MediaPipe's metric world landmarks: the ratio of each body
 * segment's in-plane world length to its length in the frame, for segments that lie roughly
 * parallel to the image. Returns the median, and the relative spread between segments.
 */
export function worldScale(
  landmarks: readonly Landmark[],
  world: readonly Landmark[] | undefined,
  width: number,
  height: number,
  minVisibility: number,
): { cmPerPixel: number; spread: number } | null {
  if (!world || world.length < 33 || landmarks.length < 33) return null;
  const estimates: number[] = [];
  for (const [a, b] of SCALE_SEGMENTS) {
    if (landmarks[a].visibility < minVisibility || landmarks[b].visibility < minVisibility)
      continue;
    const px = Math.hypot(
      (landmarks[a].x - landmarks[b].x) * width,
      (landmarks[a].y - landmarks[b].y) * height,
    );
    const dx = world[a].x - world[b].x;
    const dy = world[a].y - world[b].y;
    const dz = world[a].z - world[b].z;
    const metres = Math.hypot(dx, dy, dz);
    if (px < 8 || metres < 0.05 || Math.abs(dz) / metres > MAX_DEPTH_SLOPE) continue;
    estimates.push((Math.hypot(dx, dy) * 100) / px);
  }
  if (estimates.length < 3) return null;
  const cmPerPixel = median(estimates);
  const spread = median(estimates.map((e) => Math.abs(e - cmPerPixel))) / cmPerPixel;
  return { cmPerPixel, spread };
}

export interface CalibrationInput {
  /** The measured body height in pixels, when the whole body is visible. */
  heightPx?: { value: number; confidence: number };
  world: { cmPerPixel: number; spread: number } | null;
}

/** Picks the scale for a frame according to the requested {@link Calibration}. */
export function resolveCalibration(
  calibration: Calibration | undefined,
  input: CalibrationInput,
): { info: CalibrationInfo; guidance: GuidanceCode[] } {
  const none = (guidance: GuidanceCode[] = []) => ({
    info: { method: "none" as const, confidence: 0 },
    guidance,
  });
  const fromWorld = (): CalibrationInfo | null =>
    input.world && {
      method: "world-landmarks",
      cmPerPixel: input.world.cmPerPixel,
      confidence: WORLD_CONFIDENCE * Math.max(0, 1 - 4 * input.world.spread),
    };

  const c: Calibration = calibration ?? { method: "auto" };
  switch (c.method) {
    case "none":
      return { info: { method: "none", confidence: 1 }, guidance: [] };
    case "world-landmarks": {
      const info = fromWorld();
      return info ? { info, guidance: [] } : none();
    }
    case "reference-object": {
      const length = distance(c.from, c.to);
      if (!(c.lengthCm > 0) || !(length > 0)) return none();
      return {
        info: {
          method: "reference-object",
          cmPerPixel: c.lengthCm / length,
          confidence: REFERENCE_CONFIDENCE,
        },
        guidance: [],
      };
    }
    case "user-height":
    case "auto":
    case undefined: {
      const userHeight = c.userHeightCm;
      if (userHeight === undefined) {
        if (c.method === "user-height") return none(["CHECK_HEIGHT"]);
        const info = fromWorld();
        return info ? { info, guidance: [] } : none();
      }
      if (!isPlausibleHeight(userHeight)) return none(["CHECK_HEIGHT"]);
      if (!input.heightPx) {
        // Without a measurable height, auto mode can still fall back to the world landmarks.
        const info = c.method === "user-height" ? null : fromWorld();
        return info
          ? { info, guidance: ["FULL_BODY_NOT_VISIBLE"] }
          : none(["FULL_BODY_NOT_VISIBLE"]);
      }
      const cmPerPixel = userHeight / input.heightPx.value;
      const guidance: GuidanceCode[] = [];
      if (input.world && Math.abs(input.world.cmPerPixel / cmPerPixel - 1) > HEIGHT_MISMATCH) {
        guidance.push("CHECK_HEIGHT");
      }
      return {
        info: { method: "user-height", cmPerPixel, confidence: input.heightPx.confidence },
        guidance,
      };
    }
  }
}

function isPlausibleHeight(cm: number): boolean {
  return Number.isFinite(cm) && cm >= PLAUSIBLE_HEIGHT_CM[0] && cm <= PLAUSIBLE_HEIGHT_CM[1];
}
