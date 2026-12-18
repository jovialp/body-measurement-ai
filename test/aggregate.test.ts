import { describe, expect, it } from "vitest";
import { aggregateResults } from "../src/aggregate.js";
import type { Measurement, MeasureSuccess } from "../src/types.js";

function frame(measurements: MeasureSuccess["measurements"], cmPerPixel = 0.25): MeasureSuccess {
  return {
    success: true,
    view: "front",
    measurements,
    confidence: 0.9,
    calibration: { method: "world-landmarks", cmPerPixel, confidence: 0.6 },
    guidance: [],
    landmarks: [],
    overlay: {},
    frameWidth: 640,
    frameHeight: 480,
    timestampMs: 0,
  };
}

const cm = (value: number, confidence = 0.8): Measurement => ({
  value,
  unit: "cm",
  confidence,
  method: "silhouette",
});

describe("aggregateResults", () => {
  it("averages frames after trimming outliers and reports the variation", () => {
    const waists = [80, 81, 79, 80, 120, 80, 81, 79, 80, 40];
    const summary = aggregateResults(waists.map((w) => frame({ waistWidth: cm(w) })));

    expect(summary.frames).toBe(10);
    expect(summary.measurements.waistWidth?.value).toBeCloseTo(80, 0);
    expect(summary.variation.waistWidth).toBeLessThan(0.02);
    expect(summary.measurements.waistWidth?.confidence).toBeGreaterThan(0.7);
    expect(summary.calibration).toMatchObject({ method: "world-landmarks", cmPerPixel: 0.25 });
    expect(summary.calibration.confidence).toBeCloseTo(0.6, 10);
  });

  it("lowers the confidence of measurements that vary between frames", () => {
    const steady = aggregateResults([80, 80, 80, 80].map((w) => frame({ waistWidth: cm(w) })));
    const shaky = aggregateResults([60, 100, 62, 98].map((w) => frame({ waistWidth: cm(w) })));
    expect(shaky.variation.waistWidth).toBeGreaterThan(0.2);
    expect(shaky.measurements.waistWidth?.confidence).toBeLessThan(
      (steady.measurements.waistWidth?.confidence ?? 0) / 2,
    );
  });

  it("leaves out measurements that are missing from most frames", () => {
    const frames = [
      frame({ height: cm(175), inseam: cm(80) }),
      frame({ height: cm(176) }),
      frame({ height: cm(174) }),
    ];
    const summary = aggregateResults(frames);
    expect(summary.measurements.height?.value).toBeCloseTo(175, 5);
    expect(summary.measurements.inseam).toBeUndefined();
  });
});
