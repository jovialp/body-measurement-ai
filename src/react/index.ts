/**
 * React bindings. {@link useBodyMeasurement} runs the camera and the model for a component.
 *
 * @module body-measurement-ai/react
 */
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { type CameraOptions, setupCamera, stopCamera } from "../camera.js";
import { failure, isErrorResult } from "../errors.js";
import {
  type BodyMeasurer,
  type BodyMeasurerOptions,
  type CaptureOptions,
  type CaptureResult,
  createBodyMeasurer,
} from "../measurer.js";
import type { Calibration, ErrorResult, MeasureResult, View } from "../types.js";

export interface UseBodyMeasurementOptions {
  /** Set to `false` to stop the camera and release the model. Default `true`. */
  enabled?: boolean;
  /** Camera settings. Changing them restarts the camera. */
  camera?: Omit<CameraOptions, "signal">;
  /**
   * Model and analysis settings. Changing them reloads the model, except `calibration`, which is
   * applied to the running measurer, for example when the user enters their height.
   */
  measurer?: BodyMeasurerOptions;
  /** Minimum time between results. Default `100` ms. */
  minIntervalMs?: number;
  /** View for live results. Defaults to the measurer's `view`. */
  view?: View;
}

/**
 * - `idle`: disabled.
 * - `starting`: starting the camera and loading the model.
 * - `running`: delivering live results.
 * - `capturing`: running `capture()`.
 * - `error`: the camera or the model failed. See `error`.
 */
export type BodyMeasurementStatus = "idle" | "starting" | "running" | "capturing" | "error";

export interface UseBodyMeasurementResult {
  status: BodyMeasurementStatus;
  /** The latest result, live or from a capture in progress. */
  result: MeasureResult | null;
  /** The camera or model error that stopped measuring. */
  error: ErrorResult | null;
  /** Pauses live results, runs `measurer.capture()`, then resumes live results. */
  capture: (options?: CaptureOptions) => Promise<CaptureResult>;
}

interface Session {
  key: string;
  phase: "running" | "capturing" | "error";
  result: MeasureResult | null;
  error: ErrorResult | null;
}

interface Live {
  key: string;
  measurer: BodyMeasurer;
  video: HTMLVideoElement;
  resume: () => void;
  publish: (result: MeasureResult) => void;
}

/**
 * Starts the camera in `video`, loads the model and measures every frame. Releases everything on
 * unmount, and is safe under React StrictMode.
 *
 * Pass a ref, or the element itself (for example from a callback ref), when the video element is
 * rendered conditionally.
 */
export function useBodyMeasurement(
  video: RefObject<HTMLVideoElement | null> | HTMLVideoElement | null,
  options: UseBodyMeasurementOptions = {},
): UseBodyMeasurementResult {
  const enabled = options.enabled ?? true;
  const minIntervalMs = options.minIntervalMs ?? 100;
  const view = options.view;
  const { calibration, ...modelOptions } = options.measurer ?? {};
  // Options are compared by value, so inline objects don't restart the camera on every render.
  const cameraKey = JSON.stringify(options.camera ?? {});
  const modelKey = JSON.stringify(modelOptions);
  const calibrationKey = JSON.stringify(calibration ?? null);
  const key = JSON.stringify([cameraKey, modelKey, minIntervalMs, view ?? null]);

  const [session, setSession] = useState<Session | null>(null);
  const live = useRef<Live | null>(null);
  const latestCalibration = useRef<Calibration | undefined>(undefined);

  useEffect(() => {
    const value = JSON.parse(calibrationKey) as Calibration | null;
    latestCalibration.current = value ?? undefined;
    live.current?.measurer.setCalibration(value ?? {});
  }, [calibrationKey]);

  useEffect(() => {
    const element = video && "current" in video ? video.current : video;
    if (!enabled || !element) return;
    const camera = JSON.parse(cameraKey) as Omit<CameraOptions, "signal">;
    const model = JSON.parse(modelKey) as Omit<BodyMeasurerOptions, "calibration">;
    const controller = new AbortController();
    let measurer: BodyMeasurer | undefined;
    let lastPublished = Number.NEGATIVE_INFINITY;

    const update = (patch: Partial<Session>) =>
      setSession((previous) => ({
        key,
        phase: "running",
        result: null,
        error: null,
        ...(previous?.key === key ? previous : {}),
        ...patch,
      }));
    const fail = (error: ErrorResult) => {
      if (!controller.signal.aborted) update({ phase: "error", error });
    };
    // Throttles capture frames, which arrive at the full frame rate.
    const publish = (result: MeasureResult) => {
      const now = performance.now();
      if (now - lastPublished < minIntervalMs) return;
      lastPublished = now;
      update({ result });
    };

    void (async () => {
      const started = await setupCamera(element, { ...camera, signal: controller.signal });
      if (isErrorResult(started)) {
        if (started.code !== "CAMERA_ABORTED") fail(started);
        return;
      }
      const created = await createBodyMeasurer({
        ...model,
        calibration: latestCalibration.current,
      });
      if (isErrorResult(created)) {
        fail(created);
        return;
      }
      if (controller.signal.aborted) {
        created.dispose();
        return;
      }
      measurer = created;
      const resume = () =>
        created.start(element, (result) => update({ result }), { minIntervalMs, view });
      live.current = { key, measurer: created, video: element, resume, publish };
      resume();
      update({ phase: "running" });
    })();

    return () => {
      controller.abort();
      measurer?.dispose();
      if (live.current && live.current.measurer === measurer) live.current = null;
      stopCamera(element);
    };
  }, [enabled, video, key, cameraKey, modelKey, minIntervalMs, view]);

  const capture = useCallback(async (captureOptions: CaptureOptions = {}) => {
    const current = live.current;
    if (!current) {
      return failure("MEASURER_NOT_READY", "The camera and the model are still starting.");
    }
    const setPhase = (phase: Session["phase"]) =>
      setSession((s) => (s && s.key === current.key ? { ...s, phase } : s));

    setPhase("capturing");
    const result = await current.measurer.capture(current.video, {
      ...captureOptions,
      onFrame: (frame) => {
        current.publish(frame);
        captureOptions.onFrame?.(frame);
      },
    });
    if (live.current === current) {
      current.resume();
      setPhase("running");
    }
    return result;
  }, []);

  const active = enabled && session?.key === key ? session : null;
  return {
    status: enabled ? (active?.phase ?? "starting") : "idle",
    result: active?.result ?? null,
    error: active?.error ?? null,
    capture,
  };
}
