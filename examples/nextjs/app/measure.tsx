"use client";

import {
  type BodyMeasurements,
  combineViews,
  type GuidanceCode,
  type MeasurementName,
  recommendSize,
  SAMPLE_SIZE_CHART,
  type View,
} from "body-measurement-ai";
import { type BodyMeasurementStatus, useBodyMeasurement } from "body-measurement-ai/react";
import { useRef, useState } from "react";

const LABELS: Partial<Record<MeasurementName, string>> = {
  height: "Height",
  shoulderWidth: "Shoulder width",
  chestCircumference: "Chest",
  waistCircumference: "Waist",
  hipCircumference: "Hips",
  inseam: "Inseam",
  armLength: "Arm length",
};

const GUIDANCE: Record<GuidanceCode, string> = {
  FULL_BODY_NOT_VISIBLE: "Make sure your whole body is in view.",
  STEP_BACK: "Step back.",
  STEP_CLOSER: "Step closer.",
  FACE_CAMERA: "Face the camera.",
  TURN_SIDEWAYS: "Turn 90° to your left.",
  ARMS_AWAY_FROM_BODY: "Hold your arms slightly away from your body.",
  STAND_FEET_APART: "Stand with your feet hip-width apart.",
  STAND_STRAIGHT: "Stand up straight.",
  HOLD_STILL: "Hold still.",
  CHECK_HEIGHT: "Check the height you entered.",
};

const STATUS: Record<BodyMeasurementStatus, string> = {
  idle: "Enter your height, then start the camera.",
  starting: "Starting the camera and loading the model…",
  running: "Looking good. Capture the front when you're ready.",
  capturing: "Hold still…",
  error: "Something went wrong.",
};

function guidanceText(codes: readonly GuidanceCode[] = []): string {
  return codes.map((code) => GUIDANCE[code]).join(" ");
}

export function Measure() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [enabled, setEnabled] = useState(false);
  const [heightCm, setHeightCm] = useState("");
  const [views, setViews] = useState<Partial<Record<View, BodyMeasurements>>>({});
  const [message, setMessage] = useState<string>();

  const height = Number.parseFloat(heightCm);
  const { status, result, error, capture } = useBodyMeasurement(videoRef, {
    enabled,
    measurer: { calibration: Number.isFinite(height) ? { userHeightCm: height } : undefined },
  });

  async function captureView(view: View) {
    setMessage(view === "front" ? "Capturing the front…" : "Capturing the side…");
    const captured = await capture({ view });
    if (!captured.success) {
      setMessage(`${captured.message} ${guidanceText(captured.guidance)}`.trim());
      return;
    }
    setViews((current) => ({ ...current, [view]: captured.measurements }));
    setMessage(
      view === "front"
        ? "Front captured. Capture the side for measured circumferences."
        : "Side captured.",
    );
  }

  const body = views.front ? combineViews(views.front, views.side) : undefined;
  const size = body ? recommendSize(body, SAMPLE_SIZE_CHART) : undefined;
  const live = error ?? result;
  const hint =
    live && !live.success
      ? `${live.message} ${guidanceText(live.guidance)}`
      : guidanceText(live?.guidance);

  return (
    <section>
      <p>
        <label>
          Your height (cm){" "}
          <input
            type="number"
            min={50}
            max={250}
            value={heightCm}
            onChange={(e) => setHeightCm(e.target.value)}
          />
        </label>{" "}
        <button type="button" onClick={() => setEnabled((on) => !on)}>
          {enabled ? "Stop camera" : "Start camera"}
        </button>{" "}
        <button
          type="button"
          disabled={status !== "running"}
          onClick={() => void captureView("front")}
        >
          Capture front
        </button>{" "}
        <button
          type="button"
          disabled={status !== "running"}
          onClick={() => void captureView("side")}
        >
          Capture side
        </button>
      </p>

      <p role="status">{hint.trim() || STATUS[status]}</p>
      {message && <p aria-live="polite">{message}</p>}

      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        style={{ width: "100%", background: "#111" }}
      />

      {body && (
        <table>
          <tbody>
            {(Object.keys(LABELS) as MeasurementName[]).map((name) => {
              const m = body[name];
              return (
                m && (
                  <tr key={name}>
                    <th scope="row">{LABELS[name]}</th>
                    <td>
                      {m.value.toFixed(1)} {m.unit}
                    </td>
                    <td>{Math.round(m.confidence * 100)}% confidence</td>
                  </tr>
                )
              );
            })}
          </tbody>
        </table>
      )}
      {size?.success && <p>Suggested size on the sample chart: {size.size}</p>}
    </section>
  );
}
