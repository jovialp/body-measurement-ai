import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  asVideo,
  type cpuMask,
  fakeLandmarker,
  FakeVideo,
  type PoseOutput,
  poseOutput,
} from "./fixtures/fakes.js";
import { syntheticFrame } from "./fixtures/synthetic-body.js";

const mediapipe = vi.hoisted(() => ({
  forVisionTasks: vi.fn((basePath: string) =>
    Promise.resolve({
      wasmLoaderPath: `${basePath}/vision_wasm_internal.js`,
      wasmBinaryPath: `${basePath}/vision_wasm_internal.wasm`,
    }),
  ),
  createFromOptions: vi.fn(),
}));

vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: mediapipe.forVisionTasks },
  PoseLandmarker: { createFromOptions: mediapipe.createFromOptions },
}));

import {
  type BodyMeasurer,
  createBodyMeasurer,
  DEFAULT_WASM_BASE_URL,
  POSE_MODEL_URLS,
} from "../src/index.js";

const canvas = { width: 500, height: 800 } as HTMLCanvasElement;

beforeEach(() => {
  mediapipe.forVisionTasks.mockClear();
  mediapipe.createFromOptions.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createBodyMeasurer", () => {
  it("loads the full model on the GPU with segmentation by default", async () => {
    mediapipe.createFromOptions.mockResolvedValueOnce(fakeLandmarker(poseOutput()));

    await expect(createBodyMeasurer()).resolves.toMatchObject({ delegate: "GPU" });
    expect(mediapipe.forVisionTasks).toHaveBeenCalledWith(DEFAULT_WASM_BASE_URL);
    expect(mediapipe.createFromOptions).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        baseOptions: { modelAssetPath: POSE_MODEL_URLS.full, delegate: "GPU" },
        runningMode: "VIDEO",
        numPoses: 1,
        outputSegmentationMasks: true,
      }),
    );
  });

  it("falls back to the CPU when the GPU delegate fails", async () => {
    mediapipe.createFromOptions
      .mockRejectedValueOnce(new Error("WebGL is not available"))
      .mockResolvedValueOnce(fakeLandmarker(poseOutput()));

    await expect(createBodyMeasurer({ model: "lite" })).resolves.toMatchObject({ delegate: "CPU" });
    expect(mediapipe.createFromOptions).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        baseOptions: { modelAssetPath: POSE_MODEL_URLS.lite, delegate: "CPU" },
      }),
    );
  });

  it("resolves with MODEL_LOAD_FAILED when the model can't be loaded", async () => {
    const cause = new Error("404 Not Found");
    mediapipe.createFromOptions.mockRejectedValue(cause);

    await expect(createBodyMeasurer({ modelAssetPath: "/missing.task" })).resolves.toMatchObject({
      success: false,
      code: "MODEL_LOAD_FAILED",
      message: expect.stringContaining("404 Not Found") as string,
      cause,
    });
  });
});

describe("BodyMeasurer", () => {
  async function create(output = poseOutput()) {
    const landmarker = fakeLandmarker(output);
    mediapipe.createFromOptions.mockResolvedValueOnce(landmarker);
    const measurer = (await createBodyMeasurer()) as BodyMeasurer;
    return { measurer, landmarker };
  }

  it("measures a frame through MediaPipe", async () => {
    const { measurer } = await create();
    const result = measurer.measure(canvas, 1000);

    expect(result).toMatchObject({
      success: true,
      frameWidth: 500,
      frameHeight: 800,
      timestampMs: 1000,
      calibration: { method: "world-landmarks" },
    });
    expect(result.success && result.measurements.waistWidth?.value).toBeCloseTo(28, 0);
  });

  it("reads GPU-backed masks through a clone", async () => {
    const output = poseOutput();
    const [readable] = output.segmentationMasks as Array<ReturnType<typeof cpuMask>>;
    const clone = { ...readable, close: vi.fn() };
    const gpuMask = {
      width: readable.width,
      height: readable.height,
      hasFloat32Array: () => false,
      getAsFloat32Array: vi.fn(() => new Float32Array(readable.width * readable.height)),
      clone: vi.fn(() => clone),
    };
    output.segmentationMasks = [gpuMask];
    const { measurer } = await create(output);

    const result = measurer.measure(canvas);

    expect(result.success && result.measurements.waistWidth?.value).toBeCloseTo(28, 0);
    expect(gpuMask.getAsFloat32Array).not.toHaveBeenCalled();
    expect(clone.close).toHaveBeenCalledOnce();
  });

  it("keeps timestamps increasing", async () => {
    const { measurer, landmarker } = await create();
    measurer.measure(canvas, 50);
    measurer.measure(canvas, 50);
    measurer.measure(canvas, 10);
    expect(landmarker.detectForVideo.mock.calls.map((call) => call[1])).toEqual([50, 51, 52]);
  });

  it("reports frames without image data", async () => {
    const { measurer, landmarker } = await create();
    const video = { videoWidth: 0, videoHeight: 0, readyState: 0 } as HTMLVideoElement;
    expect(measurer.measure(video)).toMatchObject({ code: "FRAME_NOT_READY" });
    expect(landmarker.detectForVideo).not.toHaveBeenCalled();
  });

  it("reports when nobody is detected", async () => {
    const { measurer } = await create({ landmarks: [], worldLandmarks: [] });
    expect(measurer.measure(canvas)).toMatchObject({ code: "PERSON_NOT_DETECTED" });
  });

  it("turns MediaPipe exceptions into DETECTION_FAILED", async () => {
    const { measurer, landmarker } = await create();
    landmarker.detectForVideo.mockImplementationOnce(() => {
      throw new Error("Graph failed");
    });
    expect(measurer.measure(canvas)).toMatchObject({
      code: "DETECTION_FAILED",
      message: expect.stringContaining("Graph failed") as string,
    });
  });

  it("measures each new video frame until stopped", async () => {
    const { measurer } = await create();
    const video = new FakeVideo();
    const onResult = vi.fn();

    measurer.start(asVideo(video), onResult);
    video.nextFrame();
    video.nextFrame();
    expect(onResult).toHaveBeenCalledTimes(2);

    measurer.stop();
    expect(video.cancelVideoFrameCallback).toHaveBeenCalledWith(3);
    video.frameCallbacks[2](100);
    expect(onResult).toHaveBeenCalledTimes(2);
  });

  it("applies setCalibration to the following frames", async () => {
    const { measurer } = await create();
    measurer.setCalibration({ userHeightCm: 175 });
    expect(measurer.measure(canvas)).toMatchObject({ calibration: { method: "user-height" } });
  });

  it("releases the model on dispose", async () => {
    const { measurer, landmarker } = await create();
    measurer.dispose();
    expect(landmarker.close).toHaveBeenCalledOnce();
    expect(measurer.measure(canvas)).toMatchObject({ code: "MEASURER_DISPOSED" });
  });
});

describe("BodyMeasurer.capture", () => {
  async function create(...outputs: PoseOutput[]) {
    mediapipe.createFromOptions.mockResolvedValueOnce(fakeLandmarker(...outputs));
    return (await createBodyMeasurer()) as BodyMeasurer;
  }

  it("combines consecutive good frames once they agree", async () => {
    const measurer = await create(poseOutput());
    const video = new FakeVideo();
    const onFrame = vi.fn();

    const pending = measurer.capture(asVideo(video), { frames: 5, onFrame });
    for (let i = 0; i < 5; i++) video.nextFrame();

    const result = await pending;
    expect(result).toMatchObject({ success: true, view: "front", frames: 5 });
    expect(result.success && result.measurements.waistWidth?.value).toBeCloseTo(28, 0);
    expect(onFrame).toHaveBeenCalledTimes(5);
  });

  it("skips frames with blocking guidance and times out with that guidance", async () => {
    vi.useFakeTimers();
    const measurer = await create(poseOutput(syntheticFrame({}, { armAngleDeg: 3 }).frame));
    const video = new FakeVideo();

    const pending = measurer.capture(asVideo(video), { frames: 3, timeoutMs: 1000 });
    for (let i = 0; i < 5; i++) video.nextFrame();
    await vi.advanceTimersByTimeAsync(1000);

    await expect(pending).resolves.toMatchObject({
      success: false,
      code: "CAPTURE_TIMEOUT",
      guidance: expect.arrayContaining(["ARMS_AWAY_FROM_BODY"]) as string[],
    });
  });

  it("reports measurements that keep changing", async () => {
    vi.useFakeTimers();
    const measurer = await create(
      poseOutput(),
      poseOutput(syntheticFrame({ waistWidthCm: 34 }).frame),
    );
    const video = new FakeVideo();

    const pending = measurer.capture(asVideo(video), { frames: 4, timeoutMs: 1000 });
    for (let i = 0; i < 8; i++) video.nextFrame();
    await vi.advanceTimersByTimeAsync(1000);

    await expect(pending).resolves.toMatchObject({
      code: "CAPTURE_UNSTABLE",
      guidance: ["HOLD_STILL"],
    });
  });

  it("resolves with CAPTURE_ABORTED when stopped", async () => {
    const measurer = await create(poseOutput());
    const video = new FakeVideo();

    const pending = measurer.capture(asVideo(video));
    measurer.stop();

    await expect(pending).resolves.toMatchObject({ code: "CAPTURE_ABORTED" });
    expect(video.cancelVideoFrameCallback).toHaveBeenCalled();
  });
});
