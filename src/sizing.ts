import { CM_PER_INCH } from "./calibration.js";
import { failure } from "./errors.js";
import { clamp } from "./geometry.js";
import type {
  BodyMeasurements,
  ErrorResult,
  LengthUnit,
  Measurement,
  MeasurementName,
} from "./types.js";

/** Body dimensions a size chart can specify. */
export type SizeChartDimension =
  "height" | "chest" | "waist" | "hip" | "inseam" | "shoulderWidth" | "armLength";

export interface SizeRange {
  min: number;
  max: number;
}

export interface SizeChartSize {
  /** For example `"M"` or `"40"`. */
  label: string;
  /** Body measurement ranges this size is made for. Chest, waist and hip are circumferences. */
  measurements: Partial<Record<SizeChartDimension, SizeRange>>;
}

/** A garment's size chart, in the format described by `size-chart.schema.json`. */
export interface SizeChart {
  $schema?: string;
  name: string;
  /** For example `"tops"` or `"trousers"`. Informational. */
  garment?: string;
  /** Unit of every range in the chart. */
  unit: LengthUnit;
  /** Sizes from smallest to largest. */
  sizes: SizeChartSize[];
}

/**
 * How the garment should fit when the body is between sizes. `slim` picks sizes where the body is
 * near the top of the range (a snug fit); `relaxed` picks sizes where it's near the bottom.
 */
export type Fit = "slim" | "regular" | "relaxed";

export interface SizeRecommendationOptions {
  /** Default `"regular"`. */
  fit?: Fit;
  /** Relative importance of each dimension. Default `1` for chest, waist and hip, `0.5` otherwise. */
  weights?: Partial<Record<SizeChartDimension, number>>;
}

export interface DimensionFit {
  dimension: SizeChartDimension;
  /** The body measurement, in the chart's unit. */
  measured: number;
  range: SizeRange;
  fit: "below" | "within" | "above";
  /** Confidence of the measurement that was used. */
  confidence: number;
}

export interface SizeRecommendation {
  success: true;
  /** Label of the best size. */
  size: string;
  /** Heuristic 0–1 confidence in the recommendation. */
  confidence: number;
  unit: LengthUnit;
  /** How each measured dimension compares with the recommended size. */
  dimensions: DimensionFit[];
  /** Every size, best first, with a 0–1 score. */
  ranking: Array<{ size: string; score: number }>;
}

export type SizeRecommendationResult = SizeRecommendation | ErrorResult;

const DIMENSIONS: ReadonlyArray<readonly [SizeChartDimension, MeasurementName]> = [
  ["height", "height"],
  ["chest", "chestCircumference"],
  ["waist", "waistCircumference"],
  ["hip", "hipCircumference"],
  ["inseam", "inseam"],
  ["shoulderWidth", "shoulderWidth"],
  ["armLength", "armLength"],
];

const DEFAULT_WEIGHT: Readonly<Record<SizeChartDimension, number>> = {
  height: 0.5,
  chest: 1,
  waist: 1,
  hip: 1,
  inseam: 0.5,
  shoulderWidth: 0.5,
  armLength: 0.5,
};

// Where in a size's range the body should fall for each fit (0 = minimum, 1 = maximum).
const FIT_TARGET: Readonly<Record<Fit, number>> = { slim: 0.75, regular: 0.5, relaxed: 0.25 };

/**
 * Recommends a size from a chart. Every chart dimension with a calibrated measurement contributes,
 * weighted by its importance and by the measurement's confidence. Sizes are ranked by how close
 * the body falls to the preferred position in each range (see {@link Fit}).
 */
export function recommendSize(
  measurements: BodyMeasurements,
  chart: SizeChart,
  options: SizeRecommendationOptions = {},
): SizeRecommendationResult {
  const problems = validateSizeChart(chart);
  if (problems.length > 0) {
    return failure("INVALID_SIZE_CHART", `The size chart is invalid: ${problems.join("; ")}`);
  }
  const target = FIT_TARGET[options.fit ?? "regular"];

  const inputs: Array<{
    dimension: SizeChartDimension;
    measured: number;
    weight: number;
    m: Measurement;
  }> = [];
  let uncalibrated = false;
  for (const [dimension, name] of DIMENSIONS) {
    const m = measurements[name];
    if (!m || !chart.sizes.some((size) => size.measurements[dimension])) continue;
    if (m.unit === "px") {
      uncalibrated = true;
      continue;
    }
    const weight = (options.weights?.[dimension] ?? DEFAULT_WEIGHT[dimension]) * m.confidence;
    if (weight > 0)
      inputs.push({ dimension, measured: convert(m.value, m.unit, chart.unit), weight, m });
  }
  if (inputs.length === 0) {
    return uncalibrated
      ? failure(
          "MEASUREMENTS_NOT_CALIBRATED",
          "Size recommendations need measurements in centimetres or inches. Calibrate the measurer first.",
        )
      : failure(
          "NO_MATCHING_MEASUREMENTS",
          "None of the measurements matches a dimension in the size chart.",
        );
  }

  const scored = chart.sizes.map((size) => {
    let cost = 0;
    let weights = 0;
    for (const input of inputs) {
      const range = size.measurements[input.dimension];
      if (!range) continue;
      const position = (input.measured - range.min) / (range.max - range.min);
      cost += input.weight * (position - target) ** 2;
      weights += input.weight;
    }
    // Sizes that don't specify any measured dimension can't be judged.
    return { size, cost: weights > 0 ? cost / weights : Number.POSITIVE_INFINITY };
  });
  const ranked = [...scored].sort((a, b) => a.cost - b.cost);
  const best = ranked[0];

  const dimensions: DimensionFit[] = inputs.flatMap((input) => {
    const range = best.size.measurements[input.dimension];
    if (!range) return [];
    const fit =
      input.measured < range.min ? "below" : input.measured > range.max ? "above" : "within";
    return [
      {
        dimension: input.dimension,
        measured: input.measured,
        range,
        fit,
        confidence: input.m.confidence,
      },
    ];
  });

  const totalWeight = inputs.reduce((sum, i) => sum + i.weight / i.m.confidence, 0);
  const measurementConfidence =
    inputs.reduce((sum, i) => sum + i.weight, 0) / Math.max(totalWeight, Number.EPSILON);
  const within =
    dimensions.filter((d) => d.fit === "within").length / Math.max(dimensions.length, 1);
  const runnerUp = ranked[1]?.cost ?? Number.POSITIVE_INFINITY;
  const separation = clamp((runnerUp - best.cost) / 0.25, 0, 1);

  return {
    success: true,
    size: best.size.label,
    confidence: clamp(
      measurementConfidence * (0.4 + 0.6 * within) * (0.7 + 0.3 * separation),
      0,
      1,
    ),
    unit: chart.unit,
    dimensions,
    ranking: ranked.map(({ size, cost }) => ({
      size: size.label,
      score: Number.isFinite(cost) ? 1 / (1 + 4 * cost) : 0,
    })),
  };
}

/** Lists what's wrong with a size chart. An empty list means it's valid. */
export function validateSizeChart(chart: unknown): string[] {
  const problems: string[] = [];
  if (typeof chart !== "object" || chart === null) return ["the chart must be an object"];
  const c = chart as Partial<SizeChart>;
  if (typeof c.name !== "string" || c.name.length === 0)
    problems.push("`name` must be a non-empty string");
  if (c.unit !== "cm" && c.unit !== "in") problems.push('`unit` must be "cm" or "in"');
  if (!Array.isArray(c.sizes) || c.sizes.length === 0) {
    problems.push("`sizes` must be a non-empty array");
    return problems;
  }
  const known = new Set<string>(DIMENSIONS.map(([dimension]) => dimension));
  const labels = new Set<string>();
  c.sizes.forEach((size: Partial<SizeChartSize>, i) => {
    const where = `sizes[${i}]`;
    if (typeof size?.label !== "string" || size.label.length === 0) {
      problems.push(`${where}.label must be a non-empty string`);
    } else if (labels.has(size.label)) {
      problems.push(`${where}.label "${size.label}" is used more than once`);
    } else {
      labels.add(size.label);
    }
    const entries = Object.entries(size?.measurements ?? {});
    if (entries.length === 0)
      problems.push(`${where}.measurements must list at least one dimension`);
    for (const [dimension, range] of entries as Array<[string, Partial<SizeRange> | undefined]>) {
      if (!known.has(dimension))
        problems.push(`${where}.measurements.${dimension} isn't a known dimension`);
      else if (
        !range ||
        typeof range.min !== "number" ||
        typeof range.max !== "number" ||
        !Number.isFinite(range.min) ||
        !Number.isFinite(range.max) ||
        range.min >= range.max
      ) {
        problems.push(`${where}.measurements.${dimension} needs finite \`min\` < \`max\``);
      }
    }
  });
  return problems;
}

function convert(value: number, from: LengthUnit, to: LengthUnit): number {
  if (from === to) return value;
  return from === "cm" ? value / CM_PER_INCH : value * CM_PER_INCH;
}
