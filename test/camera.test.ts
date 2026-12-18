import { afterEach, describe, expect, it, vi } from "vitest";
import { setupCamera, stopCamera } from "../src/camera.js";
import { asVideo, FakeStream, FakeVideo, stubCamera } from "./fixtures/fakes.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("setupCamera", () => {
  it("reports a missing camera API and insecure contexts", async () => {
    vi.stubGlobal("navigator", {});
    await expect(setupCamera(asVideo(new FakeVideo()))).resolves.toMatchObject({
      code: "CAMERA_UNSUPPORTED",
    });
    vi.stubGlobal("window", { isSecureContext: false });
    await expect(setupCamera(asVideo(new FakeVideo()))).resolves.toMatchObject({
      code: "CAMERA_INSECURE_CONTEXT",
    });
  });

  it("maps browser errors to codes and keeps the cause", async () => {
    const denied = new DOMException("Permission denied", "NotAllowedError");
    stubCamera(() => Promise.reject(denied));
    await expect(setupCamera(asVideo(new FakeVideo()))).resolves.toEqual({
      success: false,
      code: "CAMERA_PERMISSION_DENIED",
      message: expect.any(String) as string,
      cause: denied,
    });
  });

  it("plays the stream and resolves with the video", async () => {
    const stream = new FakeStream();
    const getUserMedia = stubCamera(() => Promise.resolve(stream));
    const video = new FakeVideo();

    await expect(
      setupCamera(asVideo(video), { width: 1280, height: 720, facingMode: "user" }),
    ).resolves.toBe(video);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: { width: 1280, height: 720, facingMode: "user" },
    });
    expect(video).toMatchObject({ srcObject: stream, muted: true, playsInline: true });
    expect(video.play).toHaveBeenCalled();
  });

  it("stops the stream when aborted before the camera starts", async () => {
    let resolve: (stream: FakeStream) => void = () => {};
    stubCamera(() => new Promise((r) => (resolve = r)));
    const controller = new AbortController();
    const video = new FakeVideo();

    const pending = setupCamera(asVideo(video), { signal: controller.signal });
    controller.abort();
    const stream = new FakeStream();
    resolve(stream);

    await expect(pending).resolves.toMatchObject({ code: "CAMERA_ABORTED" });
    expect(stream.live).toBe(false);
    expect(video.srcObject).toBeNull();
  });

  it("times out when the stream never loads", async () => {
    vi.useFakeTimers();
    const stream = new FakeStream();
    stubCamera(() => Promise.resolve(stream));
    const video = new FakeVideo();
    video.autoLoad = false;

    const pending = setupCamera(asVideo(video), { timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(500);

    await expect(pending).resolves.toMatchObject({ code: "CAMERA_TIMEOUT" });
    expect(stream.live).toBe(false);
    expect(video.srcObject).toBeNull();
  });

  it("gives way to a newer setupCamera() call on the same video", async () => {
    const first = new FakeStream();
    const second = new FakeStream();
    const streams = [first, second];
    stubCamera(() => Promise.resolve(streams.shift() as FakeStream));
    const video = new FakeVideo();

    const [older, newer] = await Promise.all([
      setupCamera(asVideo(video)),
      setupCamera(asVideo(video)),
    ]);

    expect(older).toMatchObject({ code: "CAMERA_ABORTED" });
    expect(newer).toBe(video);
    expect(first.live).toBe(false);
    expect(second.live).toBe(true);
    expect(video.srcObject).toBe(second);
  });

  it("releases the camera when playback fails", async () => {
    const stream = new FakeStream();
    stubCamera(() => Promise.resolve(stream));
    const video = new FakeVideo();
    video.play.mockRejectedValueOnce(new DOMException("Autoplay blocked", "NotAllowedError"));

    await expect(setupCamera(asVideo(video))).resolves.toMatchObject({
      code: "CAMERA_PLAYBACK_FAILED",
    });
    expect(stream.live).toBe(false);
    expect(video.srcObject).toBeNull();
  });
});

describe("stopCamera", () => {
  it("stops the tracks and detaches the stream", () => {
    const stream = new FakeStream();
    const video = new FakeVideo();
    video.autoLoad = false;
    video.srcObject = stream;

    stopCamera(asVideo(video));

    expect(stream.live).toBe(false);
    expect(video.srcObject).toBeNull();
  });
});
