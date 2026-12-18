import { describe, expect, it } from "vitest";
import { LANDMARK as L } from "../src/landmarks.js";
import { analyzePose } from "../src/measure.js";
import type { MeasureResult, MeasureSuccess, MeasurementName } from "../src/types.js";
import { syntheticFrame } from "./fixtures/synthetic-body.js";

function expectSuccess(result: MeasureResult): MeasureSuccess {
  if (!result.success) throw new Error(`Expected success, got ${result.code}: ${result.message}`);
  return result;
}

function expectWithin(actual: number | undefined, expected: number, tolerance = 0.01): void {
  expect(actual).toBeDefined();
  expect(Math.abs((actual ?? Number.NaN) - expected) / expected).toBeLessThanOrEqual(tolerance);
}

describe("analyzePose", () => {
  it("measures a front-facing body from landmarks and the silhouette", () => {
    const { frame, expected } = syntheticFrame();
    const result = expectSuccess(analyzePose(frame));

    for (const name of Object.keys(expected) as MeasurementName[]) {
      expectWithin(result.measurements[name]?.value, expected[name]);
      expect(result.measurements[name]?.unit).toBe("px");
    }
    expect(result.measurements.height?.method).toBe("silhouette");
    expect(result.measurements.chestWidth?.method).toBe("silhouette");
    expect(result.measurements.shoulderWidth?.method).toBe("landmarks");
    expect(result.confidence).toBeGreaterThan(0.9);
    expect(result.overlay.waistWidth).toHaveLength(2);
    expect(result.landmarks).toHaveLength(33);
  });

  it("works when the mask resolution differs from the frame", () => {
    const { frame, expected } = syntheticFrame({}, { maskScale: 0.5 });
    const result = expectSuccess(analyzePose(frame));
    expectWithin(result.measurements.waistWidth?.value, expected.waistWidth, 0.03);
    expectWithin(result.measurements.height?.value, expected.height, 0.02);
  });

  it("estimates height from face proportions without a mask", () => {
    const { frame, expected } = syntheticFrame({}, { mask: false });
    const result = expectSuccess(analyzePose(frame));
    expect(Object.keys(result.measurements).sort()).toEqual([
      "armLength",
      "height",
      "shoulderWidth",
    ]);
    expectWithin(result.measurements.height?.value, expected.height);
    expect(result.measurements.height?.method).toBe("estimated");
    expect(result.measurements.height?.confidence).toBeLessThan(0.7);
  });

  it("lowers the confidence of torso widths when the arms touch the body", () => {
    const apart = expectSuccess(analyzePose(syntheticFrame().frame));
    const touching = expectSuccess(analyzePose(syntheticFrame({}, { armAngleDeg: 3 }).frame));
    expect(touching.measurements.chestWidth?.confidence).toBeLessThan(0.35);
    expect(touching.measurements.chestWidth?.value).toBeGreaterThan(
      apart.measurements.chestWidth?.value ?? Number.POSITIVE_INFINITY,
    );
  });

  it("skips the inseam when the legs touch", () => {
    const result = expectSuccess(analyzePose(syntheticFrame({}, { feetTogether: true }).frame));
    expect(result.measurements.inseam).toBeUndefined();
    expect(result.measurements.height).toBeDefined();
  });

  it("omits the height when the head is cut off", () => {
    const result = expectSuccess(analyzePose(syntheticFrame({}, { top: -20 }).frame));
    expect(result.measurements.height).toBeUndefined();
    expect(result.measurements.chestWidth).toBeDefined();
  });

  it("estimates the floor from the ankles when the feet aren't visible", () => {
    const hidden = {
      [L.leftHeel]: 0.1,
      [L.rightHeel]: 0.1,
      [L.leftFootIndex]: 0.1,
      [L.rightFootIndex]: 0.1,
    };
    const { frame, expected } = syntheticFrame({}, { visibilityOverrides: hidden });
    const result = expectSuccess(analyzePose(frame));
    expectWithin(result.measurements.height?.value, expected.height, 0.02);
    expect(result.measurements.height?.method).toBe("estimated");
    expect(result.measurements.inseam).toBeUndefined();
  });

  it("requires the shoulders and hips", () => {
    const { frame } = syntheticFrame({}, { visibilityOverrides: { [L.leftHip]: 0.2 } });
    expect(analyzePose(frame)).toMatchObject({ success: false, code: "KEYPOINTS_NOT_VISIBLE" });
  });

  it("respects minLandmarkVisibility", () => {
    const { frame } = syntheticFrame({}, { visibility: 0.6 });
    expect(analyzePose(frame).success).toBe(true);
    expect(analyzePose(frame, { minLandmarkVisibility: 0.7 })).toMatchObject({
      code: "KEYPOINTS_NOT_VISIBLE",
    });
  });

  it("reports no person when there are no landmarks", () => {
    expect(analyzePose({ width: 640, height: 480, landmarks: [] })).toMatchObject({
      success: false,
      code: "PERSON_NOT_DETECTED",
    });
  });
});
