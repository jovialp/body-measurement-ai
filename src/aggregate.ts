import { clamp, median } from "./geometry.js";
import type {
  BodyMeasurements,
  CalibrationInfo,
  MeasureSuccess,
  MeasurementName,
} from "./types.js";

/** Several frames combined into one estimate. */
export interface MeasurementSummary {
  measurements: BodyMeasurements;
  /** Coefficient of variation (standard deviation divided by mean) of each measurement. */
  variation: Partial<Record<MeasurementName, number>>;
  /** Median confidence of the combined measurements. */
  confidence: number;
  calibration: CalibrationInfo;
  /** Number of frames combined. */
  frames: number;
}

// Fraction of the lowest and highest values dropped before averaging.
const TRIM = 0.1;
// Measurements found in fewer frames than this are left out.
const MIN_PRESENCE = 0.5;

/**
 * Combines the measurements of several successful frames. Each measurement found in at least half
 * of the frames becomes a trimmed mean; its confidence falls when it varies between frames or is
 * missing from some.
 */
export function aggregateResults(results: readonly MeasureSuccess[]): MeasurementSummary {
  const measurements: BodyMeasurements = {};
  const variation: Partial<Record<MeasurementName, number>> = {};
  const names = new Set<MeasurementName>();
  for (const result of results) {
    for (const name of Object.keys(result.measurements) as MeasurementName[]) names.add(name);
  }

  for (const name of names) {
    const samples = results.flatMap((r) => r.measurements[name] ?? []);
    if (samples.length === 0 || samples.length < MIN_PRESENCE * results.length) continue;
    const unit = mostCommon(samples.map((s) => s.unit));
    const same = samples.filter((s) => s.unit === unit);
    const values = same.map((s) => s.value).sort((a, b) => a - b);
    const cut = Math.floor(values.length * TRIM);
    const kept = values.slice(cut, values.length - cut);
    const mean = average(kept);
    const cv = mean > 0 ? Math.sqrt(average(kept.map((v) => (v - mean) ** 2))) / mean : 0;
    variation[name] = cv;
    measurements[name] = {
      value: mean,
      unit,
      method: mostCommon(same.map((s) => s.method)),
      confidence: clamp(
        average(same.map((s) => s.confidence)) *
          (same.length / results.length) *
          Math.max(0, 1 - 4 * cv),
        0,
        1,
      ),
    };
  }

  const scales = results.flatMap((r) => r.calibration.cmPerPixel ?? []);
  const calibration: CalibrationInfo = {
    method: results.length > 0 ? mostCommon(results.map((r) => r.calibration.method)) : "none",
    confidence: results.length > 0 ? average(results.map((r) => r.calibration.confidence)) : 0,
  };
  if (scales.length > 0) calibration.cmPerPixel = median(scales);

  const confidences = Object.values(measurements).map((m) => m.confidence);
  return {
    measurements,
    variation,
    confidence: confidences.length > 0 ? median(confidences) : 0,
    calibration,
    frames: results.length,
  };
}

function average(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;
}

function mostCommon<T>(values: readonly T[]): T {
  const counts = new Map<T, number>();
  let best = values[0];
  for (const value of values) {
    const count = (counts.get(value) ?? 0) + 1;
    counts.set(value, count);
    if (count > (counts.get(best) ?? 0)) best = value;
  }
  return best;
}
