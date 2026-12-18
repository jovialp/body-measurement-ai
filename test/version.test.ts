import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MEDIAPIPE_VERSION } from "../src/mediapipe.js";

interface Manifest {
  version: string;
  dependencies?: Record<string, string>;
}

const read = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as Manifest;

describe("MediaPipe version", () => {
  // The default WASM URL embeds MEDIAPIPE_VERSION, and the runtime must match the JS package exactly.
  it("matches the exact dependency pin and the installed package", () => {
    expect(read("../package.json").dependencies?.["@mediapipe/tasks-vision"]).toBe(
      MEDIAPIPE_VERSION,
    );
    expect(read("../node_modules/@mediapipe/tasks-vision/package.json").version).toBe(
      MEDIAPIPE_VERSION,
    );
  });
});
