// Pure helpers for the accuracy benchmark: CSV parsing and error statistics.

/** Measurements compared against tape-measured values, with their CSV column names. */
export const BENCHMARK_MEASUREMENTS = /** @type {const} */ ([
  ["height", "heightCm"],
  ["shoulderWidth", "shoulderWidthCm"],
  ["chestCircumference", "chestCircumferenceCm"],
  ["waistCircumference", "waistCircumferenceCm"],
  ["hipCircumference", "hipCircumferenceCm"],
  ["inseam", "inseamCm"],
  ["armLength", "armLengthCm"],
]);

/**
 * Parses a comma-separated file whose first row is the header. Values can't contain commas.
 * @param {string} text
 * @returns {Array<Record<string, string>>}
 */
export function parseCsv(text) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  if (lines.length === 0) return [];
  const header = lines[0].split(",").map((cell) => cell.trim());
  return lines.slice(1).map((line) => {
    const cells = line.split(",").map((cell) => cell.trim());
    return Object.fromEntries(header.map((name, i) => [name, cells[i] ?? ""]));
  });
}

/**
 * @typedef {object} Pair
 * @property {string} id
 * @property {Record<string, number | undefined>} truth Tape-measured values in centimetres.
 * @property {Record<string, number | undefined>} predicted Predicted values in centimetres.
 */

/**
 * @typedef {object} ErrorSummary
 * @property {string} measurement
 * @property {number} n Number of people with both a true and a predicted value.
 * @property {number} meanAbsoluteError Centimetres.
 * @property {number} meanError Centimetres. Positive means the predictions are too large.
 * @property {number} meanAbsolutePercentError Percent.
 * @property {number} within2cm Fraction of predictions within 2 cm.
 */

/**
 * Error statistics per measurement. Measurements without any pair are left out.
 * @param {readonly Pair[]} pairs
 * @returns {ErrorSummary[]}
 */
export function summarize(pairs) {
  /** @type {ErrorSummary[]} */
  const summary = [];
  for (const [measurement] of BENCHMARK_MEASUREMENTS) {
    const errors = pairs.flatMap((pair) => {
      const truth = pair.truth[measurement];
      const predicted = pair.predicted[measurement];
      return truth !== undefined && predicted !== undefined && truth > 0
        ? [{ error: predicted - truth, truth }]
        : [];
    });
    if (errors.length === 0) continue;
    const mean = (/** @type {number[]} */ values) =>
      values.reduce((sum, v) => sum + v, 0) / values.length;
    summary.push({
      measurement,
      n: errors.length,
      meanAbsoluteError: mean(errors.map((e) => Math.abs(e.error))),
      meanError: mean(errors.map((e) => e.error)),
      meanAbsolutePercentError: mean(errors.map((e) => (Math.abs(e.error) / e.truth) * 100)),
      within2cm: errors.filter((e) => Math.abs(e.error) <= 2).length / errors.length,
    });
  }
  return summary;
}

/**
 * A Markdown table of the summary, ready to paste into the README.
 * @param {readonly ErrorSummary[]} summary
 * @returns {string}
 */
export function toMarkdown(summary) {
  const rows = summary.map(
    (s) =>
      `| ${s.measurement} | ${s.n} | ${s.meanAbsoluteError.toFixed(1)} | ${s.meanError >= 0 ? "+" : ""}${s.meanError.toFixed(1)} | ${s.meanAbsolutePercentError.toFixed(1)}% | ${Math.round(s.within2cm * 100)}% |`,
  );
  return [
    "| Measurement | People | Mean abs. error (cm) | Bias (cm) | Mean abs. error (%) | Within 2 cm |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}
