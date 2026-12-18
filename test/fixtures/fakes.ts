import { vi } from "vitest";
import type { PoseFrame } from "../../src/measure.js";
import { syntheticFrame } from "./synthetic-body.js";

export class FakeTrack {
  readyState = "live";
  stop() {
    this.readyState = "ended";
  }
}

export class FakeStream {
  readonly tracks = [new FakeTrack()];
  getTracks() {
    return this.tracks;
  }
  get live() {
    return this.tracks.some((track) => track.readyState === "live");
  }
}

/**
 * A video element that loads attached streams and delivers frames through
 * `requestVideoFrameCallback` when `nextFrame()` is called.
 */
export class FakeVideo extends EventTarget {
  muted = false;
  playsInline = false;
  error = null;
  videoWidth = 500;
  videoHeight = 800;
  readyState = 4;
  currentTime = 0;
  /** Dispatch `loadedmetadata` shortly after a stream is attached. */
  autoLoad = true;
  play = vi.fn(() => Promise.resolve());
  readonly frameCallbacks: Array<(now: number) => void> = [];
  requestVideoFrameCallback = vi.fn((callback: (now: number) => void) =>
    this.frameCallbacks.push(callback),
  );
  cancelVideoFrameCallback = vi.fn();
  private stream: unknown = null;
  private now = 0;

  get srcObject(): unknown {
    return this.stream;
  }

  set srcObject(value: unknown) {
    this.stream = value;
    if (value && this.autoLoad) {
      setTimeout(() => this.dispatchEvent(new Event("loadedmetadata")), 0);
    }
  }

  /** Delivers a new frame to the most recently registered callback. */
  nextFrame() {
    this.now += 33;
    this.frameCallbacks[this.frameCallbacks.length - 1]?.(this.now);
  }
}

export const asVideo = (video: FakeVideo) => video as unknown as HTMLVideoElement;

export function stubCamera(
  getUserMedia: () => Promise<FakeStream> = () => Promise.resolve(new FakeStream()),
) {
  const mock = vi.fn(getUserMedia);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: mock } });
  return mock;
}

/** The shape of a MediaPipe PoseLandmarkerResult, as far as this package reads it. */
export interface PoseOutput {
  landmarks: unknown[];
  worldLandmarks: unknown[];
  segmentationMasks?: unknown[];
}

export function cpuMask(data: ArrayLike<number>, width: number, height: number) {
  return { width, height, hasFloat32Array: () => true, getAsFloat32Array: vi.fn(() => data) };
}

export function poseOutput(frame: PoseFrame = syntheticFrame().frame): PoseOutput {
  const mask = frame.mask as NonNullable<typeof frame.mask>;
  return {
    landmarks: [frame.landmarks.map((landmark) => ({ ...landmark, presence: 0.99 }))],
    worldLandmarks: [frame.worldLandmarks],
    segmentationMasks: [cpuMask(mask.data, mask.width, mask.height)],
  };
}

/** A PoseLandmarker that answers each detection with the next of `outputs`, in a loop. */
export function fakeLandmarker(...outputs: PoseOutput[]) {
  let call = 0;
  return {
    detectForVideo: vi.fn(
      (_frame: unknown, _timestamp: number, callback: (output: PoseOutput) => void) =>
        callback(outputs[call++ % outputs.length]),
    ),
    close: vi.fn(),
  };
}
