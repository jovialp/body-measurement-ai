import type { BodyMeasurements } from "./types.js";

// Typical depth-to-width ratios of adult torso cross-sections, used when there's no side view.
const DEPTH_RATIO = { chest: 0.72, waist: 0.78, hip: 0.75 } as const;
const ELLIPSE_CONFIDENCE = 0.9;
const ESTIMATED_DEPTH_CONFIDENCE = 0.5;

const LEVELS = [
  ["chest", "chestWidth", "chestDepth", "chestCircumference"],
  ["waist", "waistWidth", "waistDepth", "waistCircumference"],
  ["hip", "hipWidth", "hipDepth", "hipCircumference"],
] as const;

/** Perimeter of an ellipse with the given width and depth (Ramanujan's approximation). */
export function ellipsePerimeter(width: number, depth: number): number {
  const a = width / 2;
  const b = depth / 2;
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

/**
 * Merges front-view measurements with optional side-view ones, and estimates chest, waist and hip
 * circumferences by treating each cross-section as an ellipse.
 *
 * With a side view, the ellipse uses the measured depth (`method: "silhouette"`). Without one,
 * the depth is estimated from typical body proportions (`method: "estimated"`, lower confidence).
 * Both views must use the same calibrated unit. Pixel measurements are skipped, because every
 * frame has its own scale.
 */
export function combineViews(front: BodyMeasurements, side?: BodyMeasurements): BodyMeasurements {
  const combined: BodyMeasurements = { ...front };
  if (side) {
    for (const [, , depthName] of LEVELS) {
      const depth = side[depthName];
      if (depth) combined[depthName] = depth;
    }
    if (!combined.height && side.height) combined.height = side.height;
  }

  for (const [level, widthName, depthName, circumferenceName] of LEVELS) {
    const width = combined[widthName];
    if (!width || width.unit === "px") continue;
    const depth = combined[depthName];
    combined[circumferenceName] =
      depth && depth.unit === width.unit
        ? {
            value: ellipsePerimeter(width.value, depth.value),
            unit: width.unit,
            confidence: Math.min(width.confidence, depth.confidence) * ELLIPSE_CONFIDENCE,
            method: "silhouette",
          }
        : {
            value: ellipsePerimeter(width.value, width.value * DEPTH_RATIO[level]),
            unit: width.unit,
            confidence: width.confidence * ESTIMATED_DEPTH_CONFIDENCE,
            method: "estimated",
          };
  }
  return combined;
}
