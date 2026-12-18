import { describe, expect, it } from "vitest";
import { combineViews, ellipsePerimeter } from "../src/circumference.js";
import { LANDMARK as L } from "../src/landmarks.js";
import { type AnalyzeOptions, analyzePose } from "../src/measure.js";
import type { MeasureResult, MeasureSuccess, MeasurementName } from "../src/types.js";
import { syntheticFrame } from "./fixtures/synthetic-body.js";

const PIXELS: AnalyzeOptions = { calibration: { method: "none" } };

function expectSuccess(result: MeasureResult): MeasureSuccess {
  if (!result.success) throw new Error(`Expected success, got ${result.code}: ${result.message}`);
  return result;
}

function expectWithin(actual: number | undefined, expected: number, tolerance = 0.01): void {
  expect(actual).toBeDefined();
  expect(Math.abs((actual ?? Number.NaN) - expected) / expected).toBeLessThanOrEqual(tolerance);
}

function expectMeasurements(
  result: MeasureSuccess,
  expected: Partial<Record<MeasurementName, number>>,
) {
  for (const [name, value] of Object.entries(expected) as Array<[MeasurementName, number]>) {
    expectWithin(result.measurements[name]?.value, value);
  }
}

describe("analyzePose", () => {
  it("measures a front-facing body from landmarks and the silhouette", () => {
    const { frame, expected } = syntheticFrame();
    const result = expectSuccess(analyzePose(frame, PIXELS));

    expectMeasurements(result, expected);
    expect(result.measurements.waistWidth?.unit).toBe("px");
    expect(result.measurements.height?.method).toBe("silhouette");
    expect(result.measurements.chestWidth?.method).toBe("silhouette");
    expect(result.measurements.shoulderWidth?.method).toBe("landmarks");
    expect(result.confidence).toBeGreaterThan(0.9);
    expect(result.overlay.waistWidth).toHaveLength(2);
    expect(result.landmarks).toHaveLength(33);
    expect(result.guidance).toEqual([]);
  });

  it("works when the mask resolution differs from the frame", () => {
    const { frame, expected } = syntheticFrame({}, { maskScale: 0.5 });
    const result = expectSuccess(analyzePose(frame, PIXELS));
    expectWithin(result.measurements.waistWidth?.value, expected.waistWidth ?? 0, 0.03);
    expectWithin(result.measurements.height?.value, expected.height ?? 0, 0.02);
  });

  it("estimates height from face proportions without a mask", () => {
    const { frame, expected } = syntheticFrame({}, { mask: false });
    const result = expectSuccess(analyzePose(frame, PIXELS));
    expect(Object.keys(result.measurements).sort()).toEqual([
      "armLength",
      "height",
      "shoulderWidth",
    ]);
    expectWithin(result.measurements.height?.value, expected.height ?? 0);
    expect(result.measurements.height?.method).toBe("estimated");
    expect(result.measurements.height?.confidence).toBeLessThan(0.7);
  });

  it("estimates the floor from the ankles when the feet aren't visible", () => {
    const hidden = {
      [L.leftHeel]: 0.1,
      [L.rightHeel]: 0.1,
      [L.leftFootIndex]: 0.1,
      [L.rightFootIndex]: 0.1,
    };
    const { frame, expected } = syntheticFrame({}, { visibilityOverrides: hidden });
    const result = expectSuccess(analyzePose(frame, PIXELS));
    expectWithin(result.measurements.height?.value, expected.height ?? 0, 0.02);
    expect(result.measurements.height?.method).toBe("estimated");
    expect(result.measurements.inseam).toBeUndefined();
  });

  it("requires the shoulders and hips", () => {
    const { frame } = syntheticFrame({}, { visibilityOverrides: { [L.leftHip]: 0.2 } });
    expect(analyzePose(frame)).toMatchObject({
      success: false,
      code: "KEYPOINTS_NOT_VISIBLE",
      guidance: ["FULL_BODY_NOT_VISIBLE"],
    });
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

describe("analyzePose guidance", () => {
  it("asks to hold the arms away from the body and lowers the affected widths", () => {
    const apart = expectSuccess(analyzePose(syntheticFrame().frame, PIXELS));
    const touching = expectSuccess(
      analyzePose(syntheticFrame({}, { armAngleDeg: 3 }).frame, PIXELS),
    );
    expect(touching.guidance).toContain("ARMS_AWAY_FROM_BODY");
    expect(touching.measurements.chestWidth?.confidence).toBeLessThan(0.35);
    expect(touching.measurements.chestWidth?.value).toBeGreaterThan(
      apart.measurements.chestWidth?.value ?? Number.POSITIVE_INFINITY,
    );
  });

  it("asks to stand with the feet apart when the legs touch", () => {
    const result = expectSuccess(analyzePose(syntheticFrame({}, { feetTogether: true }).frame));
    expect(result.measurements.inseam).toBeUndefined();
    expect(result.guidance).toEqual(["STAND_FEET_APART"]);
  });

  it.each([
    ["a lunge", L.leftKnee, { dx: 0.15, dy: 0.02 }],
    ["bent knees", L.leftAnkle, { dx: 0.15, dy: -0.1 }],
  ])("asks to stand straight with %s and lowers the leg-dependent measurements", (_, moved, by) => {
    const { frame } = syntheticFrame();
    const landmarks = frame.landmarks.map((p, i) =>
      i === moved ? { ...p, x: p.x + by.dx, y: p.y + by.dy } : p,
    );
    const straight = expectSuccess(analyzePose(frame, PIXELS));
    const bent = expectSuccess(analyzePose({ ...frame, landmarks }, PIXELS));

    expect(bent.guidance).toEqual(["STAND_STRAIGHT"]);
    for (const name of ["height", "hipWidth", "inseam"] as const) {
      expect(bent.measurements[name]?.confidence).toBeLessThan(0.35);
    }
    expect(bent.measurements.waistWidth?.confidence).toBe(
      straight.measurements.waistWidth?.confidence,
    );
  });

  it("asks to step back when the head is cut off", () => {
    const result = expectSuccess(analyzePose(syntheticFrame({}, { top: -20 }).frame));
    expect(result.measurements.height).toBeUndefined();
    expect(result.measurements.chestWidth).toBeDefined();
    expect(result.guidance).toEqual(expect.arrayContaining(["FULL_BODY_NOT_VISIBLE", "STEP_BACK"]));
  });

  it("asks to step closer when the body is small in the frame", () => {
    const result = expectSuccess(analyzePose(syntheticFrame({}, { pxPerCm: 1.5 }).frame));
    expect(result.guidance).toEqual(["STEP_CLOSER"]);
  });

  it("asks to face the camera when a side-on body is measured as a front view", () => {
    const result = expectSuccess(analyzePose(syntheticFrame({}, { view: "side" }).frame, PIXELS));
    expect(result.guidance).toContain("FACE_CAMERA");
    expect(result.confidence).toBeLessThanOrEqual(0.3);
  });
});

describe("analyzePose calibration", () => {
  it("converts to centimetres with the world landmarks by default", () => {
    const result = expectSuccess(analyzePose(syntheticFrame().frame));
    expect(result.calibration.method).toBe("world-landmarks");
    expectWithin(result.calibration.cmPerPixel, 0.25);
    expect(result.measurements.height).toMatchObject({ unit: "cm" });
    expectWithin(result.measurements.height?.value, 175);
    expectWithin(result.measurements.waistWidth?.value, 28);
    expect(result.measurements.waistWidth?.confidence).toBeLessThanOrEqual(0.6);
  });

  it("uses the user's height when given, in the requested unit", () => {
    const result = expectSuccess(
      analyzePose(syntheticFrame().frame, { calibration: { userHeightCm: 175 }, unit: "in" }),
    );
    expect(result.calibration.method).toBe("user-height");
    expect(result.guidance).toEqual([]);
    expect(result.measurements.inseam).toMatchObject({ unit: "in" });
    expectWithin(result.measurements.inseam?.value, 80 / 2.54);
    expect(result.measurements.inseam?.confidence).toBeGreaterThan(0.9);
  });

  it("flags an entered height that doesn't match the world landmarks", () => {
    const result = expectSuccess(
      analyzePose(syntheticFrame().frame, { calibration: { userHeightCm: 120 } }),
    );
    expect(result.calibration.method).toBe("user-height");
    expect(result.guidance).toContain("CHECK_HEIGHT");
  });

  it("rejects implausible heights and keeps pixels", () => {
    const result = expectSuccess(
      analyzePose(syntheticFrame().frame, {
        calibration: { method: "user-height", userHeightCm: 17.5 },
      }),
    );
    expect(result.calibration.method).toBe("none");
    expect(result.measurements.height?.unit).toBe("px");
    expect(result.guidance).toContain("CHECK_HEIGHT");
  });

  it("falls back to the world landmarks when the height can't be measured", () => {
    const result = expectSuccess(
      analyzePose(syntheticFrame({}, { top: -20 }).frame, { calibration: { userHeightCm: 175 } }),
    );
    expect(result.calibration.method).toBe("world-landmarks");
    expectWithin(result.measurements.waistWidth?.value, 28);
  });

  it("scales from a reference object", () => {
    const card = { from: { x: 100, y: 100 }, to: { x: 100 + 8.56 * 4, y: 100 }, lengthCm: 8.56 };
    const result = expectSuccess(
      analyzePose(syntheticFrame().frame, { calibration: { method: "reference-object", ...card } }),
    );
    expect(result.calibration.method).toBe("reference-object");
    expectWithin(result.measurements.hipWidth?.value, 35);
  });
});

describe("side view", () => {
  it("measures body depths side-on", () => {
    const { frame, expected } = syntheticFrame({}, { view: "side" });
    const result = expectSuccess(analyzePose(frame, { ...PIXELS, view: "side" }));
    expect(Object.keys(result.measurements).sort()).toEqual([
      "chestDepth",
      "height",
      "hipDepth",
      "waistDepth",
    ]);
    expectMeasurements(result, expected);
    expect(result.guidance).toEqual([]);
  });

  it("asks to turn sideways when a front view is measured as a side view", () => {
    const result = expectSuccess(analyzePose(syntheticFrame().frame, { view: "side" }));
    expect(result.guidance).toContain("TURN_SIDEWAYS");
  });
});

describe("circumferences", () => {
  it("are exact for circles", () => {
    expect(ellipsePerimeter(10, 10)).toBeCloseTo(10 * Math.PI, 10);
  });

  it("are estimated from the front view alone, with lower confidence", () => {
    const { measurements } = expectSuccess(analyzePose(syntheticFrame().frame));
    expect(measurements.waistCircumference).toMatchObject({ unit: "cm", method: "estimated" });
    expectWithin(measurements.waistCircumference?.value, ellipsePerimeter(28, 28 * 0.78));
    expect(measurements.waistCircumference?.confidence).toBeLessThan(0.35);
  });

  it("combine front widths with side depths", () => {
    const front = expectSuccess(analyzePose(syntheticFrame().frame)).measurements;
    const side = expectSuccess(
      analyzePose(syntheticFrame({}, { view: "side" }).frame, { view: "side" }),
    ).measurements;

    const combined = combineViews(front, side);

    expect(combined.chestCircumference?.method).toBe("silhouette");
    expectWithin(combined.chestCircumference?.value, ellipsePerimeter(32, 24));
    expectWithin(combined.waistCircumference?.value, ellipsePerimeter(28, 21));
    expectWithin(combined.hipCircumference?.value, ellipsePerimeter(35, 25));
    expect(combined.waistDepth).toEqual(side.waistDepth);
  });

  it("aren't computed from pixel measurements", () => {
    const front = expectSuccess(analyzePose(syntheticFrame().frame, PIXELS)).measurements;
    expect(front.waistCircumference).toBeUndefined();
    expect(combineViews(front).waistCircumference).toBeUndefined();
  });
});
