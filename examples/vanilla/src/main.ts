import {
  type BodyMeasurer,
  type BodyMeasurements,
  type Calibration,
  CM_PER_INCH,
  combineViews,
  createBodyMeasurer,
  type GuidanceCode,
  isErrorResult,
  type LengthUnit,
  type MeasureResult,
  type MeasurementName,
  POSE_CONNECTIONS,
  recommendSize,
  SAMPLE_SIZE_CHART,
  setupCamera,
  type View,
} from "body-measurement-ai";

const GUIDANCE: Record<GuidanceCode, string> = {
  FULL_BODY_NOT_VISIBLE: "Make sure your whole body, from head to feet, is in view.",
  STEP_BACK: "Step back from the camera.",
  STEP_CLOSER: "Step closer to the camera.",
  FACE_CAMERA: "Face the camera.",
  TURN_SIDEWAYS: "Turn 90° to your left.",
  ARMS_AWAY_FROM_BODY: "Hold your arms slightly away from your body.",
  STAND_FEET_APART: "Stand with your feet hip-width apart.",
  STAND_STRAIGHT: "Stand up straight.",
  HOLD_STILL: "Hold still.",
  CHECK_HEIGHT: "Check the height you entered.",
};

const LABELS: Record<MeasurementName, string> = {
  height: "Height",
  shoulderWidth: "Shoulder width",
  chestWidth: "Chest width",
  waistWidth: "Waist width",
  hipWidth: "Hip width",
  chestDepth: "Chest depth",
  waistDepth: "Waist depth",
  hipDepth: "Hip depth",
  chestCircumference: "Chest circumference",
  waistCircumference: "Waist circumference",
  hipCircumference: "Hip circumference",
  inseam: "Inseam",
  armLength: "Arm length",
};

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = element<HTMLVideoElement>("video");
const canvas = element<HTMLCanvasElement>("canvas");
const heightInput = element<HTMLInputElement>("height");
const unitSelect = element<HTMLSelectElement>("unit");
const startButton = element<HTMLButtonElement>("start");
const captureFrontButton = element<HTMLButtonElement>("capture-front");
const captureSideButton = element<HTMLButtonElement>("capture-side");
const photoInput = element<HTMLInputElement>("photo");
const statusLine = element<HTMLParagraphElement>("status");
const resultsBody = element<HTMLTableSectionElement>("results");
const sizeLine = element<HTMLParagraphElement>("size");
const context = canvas.getContext("2d");

let loading: Promise<BodyMeasurer | undefined> | undefined;
const captured: Partial<Record<View, BodyMeasurements>> = {};

heightInput.addEventListener("change", () => {
  void loading?.then((measurer) => measurer?.setCalibration(calibration()));
});
unitSelect.addEventListener("change", () => showMeasurements());
startButton.addEventListener("click", () => void startCamera());
captureFrontButton.addEventListener("click", () => void capture("front"));
captureSideButton.addEventListener("click", () => void capture("side"));
photoInput.addEventListener("change", () => void measurePhoto());

function calibration(): Calibration {
  const heightCm = Number.parseFloat(heightInput.value);
  return Number.isFinite(heightCm) ? { userHeightCm: heightCm } : { method: "auto" };
}

function getMeasurer(): Promise<BodyMeasurer | undefined> {
  loading ??= (async () => {
    setStatus("Loading the pose model…");
    const measurer = await createBodyMeasurer({ calibration: calibration() });
    if (isErrorResult(measurer)) {
      setStatus(measurer.message, true);
      loading = undefined;
      return undefined;
    }
    return measurer;
  })();
  return loading;
}

async function startCamera() {
  startButton.disabled = true;
  setStatus("Starting the camera…");
  const camera = await setupCamera(video, { width: 1280, height: 720 });
  if (isErrorResult(camera)) {
    setStatus(camera.message, true);
    startButton.disabled = false;
    return;
  }
  const measurer = await getMeasurer();
  if (!measurer) {
    startButton.disabled = false;
    return;
  }
  measureLive(measurer);
  captureFrontButton.disabled = false;
  captureSideButton.disabled = false;
}

function measureLive(measurer: BodyMeasurer) {
  measurer.start(
    video,
    (result) => {
      draw(video, result);
      describe(result);
    },
    { minIntervalMs: 50 },
  );
}

async function capture(view: View) {
  const measurer = await getMeasurer();
  if (!measurer) return;
  captureFrontButton.disabled = true;
  captureSideButton.disabled = true;
  setStatus(
    view === "front"
      ? "Capturing the front. Face the camera and hold still…"
      : "Capturing the side. Turn 90° to your left and hold still…",
  );

  const result = await measurer.capture(video, {
    view,
    onFrame: (frame) => {
      draw(video, frame);
      describe(frame, true);
    },
  });
  measureLive(measurer);
  captureFrontButton.disabled = false;
  captureSideButton.disabled = false;

  if (!result.success) {
    setStatus(`${result.message} ${guidanceText(result.guidance)}`.trim(), true);
    return;
  }
  captured[view] = result.measurements;
  setStatus(
    view === "front"
      ? "Front captured. Capture the side too for measured circumferences."
      : "Side captured.",
  );
  showMeasurements();
}

async function measurePhoto() {
  const file = photoInput.files?.[0];
  if (!file) return;
  const measurer = await getMeasurer();
  if (!measurer) return;
  measurer.stop();

  let photo: ImageBitmap;
  try {
    // Unlike an <img> with an object URL, this needs no `img-src blob:` in a Content Security Policy.
    photo = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    setStatus("That file couldn't be read as an image.", true);
    return;
  }
  const result = measurer.measure(photo);
  draw(photo, result);
  photo.close();

  describe(result);
  if (result.success) {
    captured.front = result.measurements;
    delete captured.side;
    showMeasurements();
  }
}

function describe(result: MeasureResult, capturing = false) {
  if (!result.success) {
    setStatus(`${result.message} ${guidanceText(result.guidance)}`.trim(), true);
    return;
  }
  const hints = guidanceText(result.guidance);
  if (hints || !capturing) setStatus(hints || "Looking good. Capture the front when you're ready.");
  if (!captured.front && !captured.side) showMeasurements(result.measurements);
}

function guidanceText(codes: readonly GuidanceCode[] = []): string {
  return codes.map((code) => GUIDANCE[code]).join(" ");
}

function showMeasurements(live?: BodyMeasurements) {
  const measurements = live ?? combineViews(captured.front ?? {}, captured.side);
  const unit = unitSelect.value as LengthUnit;
  const rows = (Object.keys(LABELS) as MeasurementName[]).flatMap((name) => {
    const m = measurements[name];
    if (!m) return [];
    const value =
      m.unit === "px"
        ? `${Math.round(m.value)} px`
        : `${format(convert(m.value, m.unit, unit))} ${unit}`;
    const row = document.createElement("tr");
    for (const text of [LABELS[name], value, `${Math.round(m.confidence * 100)}%`, m.method]) {
      const cell = document.createElement("td");
      cell.textContent = text;
      row.append(cell);
    }
    return [row];
  });
  resultsBody.replaceChildren(...rows);

  const size = recommendSize(measurements, SAMPLE_SIZE_CHART);
  sizeLine.textContent = size.success
    ? `Suggested size on the sample chart: ${size.size} (confidence ${Math.round(size.confidence * 100)}%).`
    : "";
}

function draw(source: HTMLVideoElement | ImageBitmap, result: MeasureResult) {
  const width = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const height = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!context || width === 0 || height === 0) return;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  context.drawImage(source, 0, 0, width, height);
  if (!result.success) return;

  context.lineWidth = Math.max(2, width / 320);
  context.strokeStyle = "rgba(0, 200, 255, 0.8)";
  for (const [a, b] of POSE_CONNECTIONS) {
    const from = result.landmarks[a];
    const to = result.landmarks[b];
    if (from.visibility < 0.5 || to.visibility < 0.5) continue;
    context.beginPath();
    context.moveTo(from.x * width, from.y * height);
    context.lineTo(to.x * width, to.y * height);
    context.stroke();
  }

  const scale = width / result.frameWidth;
  context.strokeStyle = "rgba(255, 196, 0, 0.95)";
  for (const line of Object.values(result.overlay)) {
    if (!line || line.length < 2) continue;
    context.beginPath();
    line.forEach((point, i) => {
      if (i === 0) context.moveTo(point.x * scale, point.y * scale);
      else context.lineTo(point.x * scale, point.y * scale);
    });
    context.stroke();
  }
}

function setStatus(text: string, error = false) {
  statusLine.textContent = text;
  statusLine.classList.toggle("error", error);
}

function convert(value: number, from: LengthUnit, to: LengthUnit): number {
  if (from === to) return value;
  return from === "cm" ? value / CM_PER_INCH : value * CM_PER_INCH;
}

function format(value: number): string {
  return value.toFixed(value >= 100 ? 0 : 1);
}
