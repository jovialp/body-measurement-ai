// Browser runner for the accuracy benchmark. Served from the repository root after `npm run build`.
import {
  aggregateResults,
  combineViews,
  createBodyMeasurer,
  isErrorResult,
} from "body-measurement-ai";
import { BENCHMARK_MEASUREMENTS, parseCsv, summarize, toMarkdown } from "./metrics.js";

// Each photo is measured several times and the successful results are combined.
const REPEATS = 5;

const $ = (id) => document.getElementById(id);
const status = (text) => {
  $("status").textContent = text;
};

$("run").addEventListener("click", () => {
  run().catch((error) => status(`Failed: ${error instanceof Error ? error.message : error}`));
});

async function run() {
  const csvFile = $("csv").files?.[0];
  const photos = new Map([...($("photos").files ?? [])].map((file) => [file.name, file]));
  if (!csvFile) throw new Error("Choose the ground truth CSV first.");
  const rows = parseCsv(await csvFile.text());
  const calibrationMode = $("calibration").value;

  status("Loading the model…");
  const measurer = await createBodyMeasurer({ model: "heavy" });
  if (isErrorResult(measurer)) throw new Error(measurer.message);

  const pairs = [];
  const predictionsCsv = [["id", ...BENCHMARK_MEASUREMENTS.map(([, column]) => column)].join(",")];
  try {
    for (const [index, row] of rows.entries()) {
      status(`Measuring ${row.id} (${index + 1}/${rows.length})…`);
      const truth = Object.fromEntries(
        BENCHMARK_MEASUREMENTS.map(([name, column]) => [name, toNumber(row[column])]),
      );
      measurer.setCalibration(
        calibrationMode === "user-height"
          ? { method: "user-height", userHeightCm: truth.height ?? Number.NaN }
          : { method: "world-landmarks" },
      );
      const front = await measurePhoto(measurer, photos.get(row.front), "front");
      const side = await measurePhoto(measurer, photos.get(row.side), "side");
      const combined = front ? combineViews(front, side) : {};
      const predicted = Object.fromEntries(
        BENCHMARK_MEASUREMENTS.map(([name]) => {
          const m = combined[name];
          return [name, m && m.unit === "cm" ? m.value : undefined];
        }),
      );
      if (calibrationMode === "user-height") predicted.height = undefined;
      pairs.push({ id: row.id, truth, predicted });
      predictionsCsv.push(
        [row.id, ...BENCHMARK_MEASUREMENTS.map(([name]) => predicted[name]?.toFixed(1) ?? "")].join(
          ",",
        ),
      );
    }
  } finally {
    measurer.dispose();
  }

  const summary = summarize(pairs);
  $("results").innerHTML = "";
  const pre = document.createElement("pre");
  pre.textContent = toMarkdown(summary);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([predictionsCsv.join("\n")], { type: "text/csv" }));
  link.download = "predictions.csv";
  link.textContent = "Download predictions.csv";
  $("results").append(pre, link);
  status(`Done: ${pairs.length} people.`);
}

async function measurePhoto(measurer, file, view) {
  if (!file) return undefined;
  const image = new Image();
  image.src = URL.createObjectURL(file);
  await image.decode();
  const results = [];
  for (let i = 0; i < REPEATS; i++) {
    const result = measurer.measure(image, undefined, { view });
    if (result.success) results.push(result);
  }
  URL.revokeObjectURL(image.src);
  return results.length > 0 ? aggregateResults(results).measurements : undefined;
}

function toNumber(value) {
  const number = Number.parseFloat(value ?? "");
  return Number.isFinite(number) ? number : undefined;
}
