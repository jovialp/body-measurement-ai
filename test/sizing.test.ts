import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { SAMPLE_SIZE_CHART } from "../src/size-charts.js";
import { recommendSize, type SizeChart, validateSizeChart } from "../src/sizing.js";
import type { BodyMeasurements, Measurement } from "../src/types.js";

const cm = (value: number, confidence = 0.9): Measurement => ({
  value,
  unit: "cm",
  confidence,
  method: "silhouette",
});

const body = (chest: number, waist: number, hip: number): BodyMeasurements => ({
  chestCircumference: cm(chest),
  waistCircumference: cm(waist),
  hipCircumference: cm(hip),
});

const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

describe("recommendSize", () => {
  it("picks the size whose ranges contain the body", () => {
    const result = recommendSize(body(98, 82, 102), SAMPLE_SIZE_CHART);
    if (!result.success) throw new Error(result.message);

    expect(result).toMatchObject({ size: "M", unit: "cm" });
    expect(result.dimensions.map((d) => d.fit)).toEqual(["within", "within", "within"]);
    expect(result.ranking[0]).toEqual({ size: "M", score: 1 });
    expect(result.confidence).toBeGreaterThan(0.85);
  });

  it("follows the fit preference between sizes", () => {
    const boundary = body(102, 86, 106);
    expect(recommendSize(boundary, SAMPLE_SIZE_CHART, { fit: "slim" })).toMatchObject({
      size: "M",
    });
    expect(recommendSize(boundary, SAMPLE_SIZE_CHART, { fit: "relaxed" })).toMatchObject({
      size: "L",
    });
  });

  it("converts units and flags dimensions outside the recommended size", () => {
    const inches: BodyMeasurements = {
      waistCircumference: { value: 140 / 2.54, unit: "in", confidence: 0.9, method: "silhouette" },
    };
    const result = recommendSize(inches, SAMPLE_SIZE_CHART);
    if (!result.success) throw new Error(result.message);

    expect(result).toMatchObject({
      size: "XXL",
      dimensions: [{ dimension: "waist", fit: "above" }],
    });
    expect(result.dimensions[0].measured).toBeCloseTo(140, 6);
    expect(result.confidence).toBeLessThan(0.5);
  });

  it("trusts confident measurements more", () => {
    const measurements = { chestCircumference: cm(90, 0.1), waistCircumference: cm(90, 0.9) };
    expect(recommendSize(measurements, SAMPLE_SIZE_CHART)).toMatchObject({ size: "L" });
  });

  it("needs calibrated measurements of the chart's dimensions", () => {
    const pixels: BodyMeasurements = {
      waistCircumference: { value: 300, unit: "px", confidence: 1, method: "silhouette" },
    };
    expect(recommendSize(pixels, SAMPLE_SIZE_CHART)).toMatchObject({
      code: "MEASUREMENTS_NOT_CALIBRATED",
    });
    expect(recommendSize({ inseam: cm(80) }, SAMPLE_SIZE_CHART)).toMatchObject({
      code: "NO_MATCHING_MEASUREMENTS",
    });
  });

  it("rejects invalid charts", () => {
    const chart = {
      name: "Broken",
      unit: "cm",
      sizes: [
        { label: "M", measurements: { waist: { min: 90, max: 80 } } },
        { label: "M", measurements: { neck: { min: 1, max: 2 } } },
      ],
    };
    expect(validateSizeChart(chart)).toEqual([
      "sizes[0].measurements.waist needs finite `min` < `max`",
      'sizes[1].label "M" is used more than once',
      "sizes[1].measurements.neck isn't a known dimension",
    ]);
    expect(recommendSize(body(98, 82, 102), chart as SizeChart)).toMatchObject({
      success: false,
      code: "INVALID_SIZE_CHART",
    });
  });
});

describe("size chart files", () => {
  const schema = readJson("../size-charts/size-chart.schema.json") as object;
  const sample = readJson("../size-charts/sample-unisex-tops.json") as SizeChart;

  it("include a sample that matches SAMPLE_SIZE_CHART and the schema", () => {
    const { $schema, ...data } = sample;
    expect($schema).toBe("./size-chart.schema.json");
    expect(data).toEqual(SAMPLE_SIZE_CHART);
    expect(new Ajv2020({ allErrors: true }).compile(schema)(sample)).toBe(true);
    expect(validateSizeChart(sample)).toEqual([]);
  });

  it("include a schema that rejects malformed charts", () => {
    const validate = new Ajv2020().compile(schema);
    expect(validate({ name: "Shirts", unit: "mm", sizes: [] })).toBe(false);
    expect(
      validate({ name: "Shirts", unit: "cm", sizes: [{ label: "M", measurements: {} }] }),
    ).toBe(false);
  });
});
