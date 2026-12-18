// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CaptureResult } from "../src/measurer.js";
import {
  asVideo,
  fakeLandmarker,
  FakeStream,
  FakeVideo,
  poseOutput,
  stubCamera,
} from "./fixtures/fakes.js";

const mediapipe = vi.hoisted(() => ({
  forVisionTasks: vi.fn(() => Promise.resolve({ wasmLoaderPath: "", wasmBinaryPath: "" })),
  createFromOptions: vi.fn(),
}));

vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: mediapipe.forVisionTasks },
  PoseLandmarker: { createFromOptions: mediapipe.createFromOptions },
}));

import { useBodyMeasurement } from "../src/react/index.js";

beforeEach(() => {
  mediapipe.createFromOptions.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("useBodyMeasurement", () => {
  it("measures live, survives StrictMode and releases everything on unmount", async () => {
    const streams: FakeStream[] = [];
    stubCamera(() => {
      const stream = new FakeStream();
      streams.push(stream);
      return Promise.resolve(stream);
    });
    const landmarker = fakeLandmarker(poseOutput());
    mediapipe.createFromOptions.mockResolvedValue(landmarker);
    const video = new FakeVideo();

    const { result, unmount } = renderHook(() => useBodyMeasurement(asVideo(video)), {
      wrapper: StrictMode,
    });
    expect(result.current.status).toBe("starting");
    await waitFor(() => expect(result.current.status).toBe("running"));

    act(() => video.nextFrame());
    expect(result.current.result).toMatchObject({ success: true });
    expect(streams.filter((stream) => stream.live)).toHaveLength(1);
    expect(mediapipe.createFromOptions).toHaveBeenCalledTimes(1);

    unmount();
    expect(streams.some((stream) => stream.live)).toBe(false);
    expect(landmarker.close).toHaveBeenCalledOnce();
  });

  it("reports camera errors", async () => {
    stubCamera(() => Promise.reject(new DOMException("Denied", "NotAllowedError")));

    const { result } = renderHook(() => useBodyMeasurement(asVideo(new FakeVideo())));

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.error).toMatchObject({ code: "CAMERA_PERMISSION_DENIED" });
    expect(mediapipe.createFromOptions).not.toHaveBeenCalled();
  });

  it("applies a new calibration without reloading the model", async () => {
    stubCamera();
    mediapipe.createFromOptions.mockResolvedValue(fakeLandmarker(poseOutput()));
    const video = new FakeVideo();

    const { result, rerender } = renderHook(
      ({ heightCm }: { heightCm?: number }) =>
        useBodyMeasurement(asVideo(video), {
          measurer: { calibration: heightCm ? { userHeightCm: heightCm } : undefined },
        }),
      { initialProps: {} },
    );
    await waitFor(() => expect(result.current.status).toBe("running"));

    rerender({ heightCm: 175 });
    act(() => video.nextFrame());

    expect(result.current.result).toMatchObject({ calibration: { method: "user-height" } });
    expect(mediapipe.createFromOptions).toHaveBeenCalledTimes(1);
  });

  it("captures, then resumes live results", async () => {
    stubCamera();
    mediapipe.createFromOptions.mockResolvedValue(fakeLandmarker(poseOutput()));
    const video = new FakeVideo();
    const { result } = renderHook(() => useBodyMeasurement(asVideo(video), { minIntervalMs: 0 }));
    await waitFor(() => expect(result.current.status).toBe("running"));

    let pending: Promise<CaptureResult> | undefined;
    act(() => {
      pending = result.current.capture({ frames: 3 });
    });
    expect(result.current.status).toBe("capturing");

    await act(async () => {
      for (let i = 0; i < 3; i++) video.nextFrame();
      await pending;
    });

    await expect(pending).resolves.toMatchObject({ success: true, frames: 3 });
    expect(result.current.status).toBe("running");
  });

  it("stays idle while disabled", () => {
    const getUserMedia = stubCamera();
    const { result } = renderHook(() =>
      useBodyMeasurement(asVideo(new FakeVideo()), { enabled: false }),
    );
    expect(result.current.status).toBe("idle");
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("can't capture before the measurer is running", async () => {
    stubCamera(() => new Promise(() => {}));
    const { result } = renderHook(() => useBodyMeasurement(asVideo(new FakeVideo())));
    await expect(result.current.capture()).resolves.toMatchObject({ code: "MEASURER_NOT_READY" });
  });
});
