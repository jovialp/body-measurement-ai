import { LANDMARK as L } from "../../src/landmarks.js";
import type { PoseFrame } from "../../src/measure.js";
import type { Landmark, MeasurementName, View } from "../../src/types.js";

/** True body dimensions in centimetres. Widths and depths are silhouette sizes. */
export interface BodySpec {
  heightCm: number;
  shoulderWidthCm: number;
  chestWidthCm: number;
  waistWidthCm: number;
  hipWidthCm: number;
  chestDepthCm: number;
  waistDepthCm: number;
  hipDepthCm: number;
  inseamCm: number;
  upperArmCm: number;
  forearmCm: number;
}

export interface SceneSpec {
  view: View;
  width: number;
  height: number;
  pxPerCm: number;
  /** Frame row of the crown of the head. */
  top: number;
  /** Front view: arm angle away from the body, in degrees. Small angles touch the torso. */
  armAngleDeg: number;
  feetTogether: boolean;
  mask: boolean;
  /** Mask resolution relative to the frame. */
  maskScale: number;
  visibility: number;
  /** Per-landmark visibility overrides. */
  visibilityOverrides: Partial<Record<number, number>>;
}

export const BODY: BodySpec = {
  heightCm: 175,
  shoulderWidthCm: 36,
  chestWidthCm: 32,
  waistWidthCm: 28,
  hipWidthCm: 35,
  chestDepthCm: 24,
  waistDepthCm: 21,
  hipDepthCm: 25,
  inseamCm: 80,
  upperArmCm: 30,
  forearmCm: 26,
};

const SCENE: SceneSpec = {
  view: "front",
  width: 500,
  height: 800,
  pxPerCm: 4,
  top: 40,
  armAngleDeg: 35,
  feetTogether: false,
  mask: true,
  maskScale: 1,
  visibility: 0.99,
  visibilityOverrides: {},
};

type P = { x: number; y: number };
type Shape = (p: P) => boolean;

const LEFT = new Set<number>(
  Object.entries(L)
    .filter(([name]) => /^left|Left$/.test(name))
    .map(([, index]) => index),
);
const RIGHT = new Set<number>(
  Object.entries(L)
    .filter(([name]) => /^right|Right$/.test(name))
    .map(([, index]) => index),
);

/**
 * Renders a person facing the camera in an A-pose (`view: "front"`) or standing side-on facing
 * left (`view: "side"`): the 33 landmarks, world landmarks and a binary segmentation mask, plus the
 * expected pixel measurements.
 */
export function syntheticFrame(
  bodySpec: Partial<BodySpec> = {},
  sceneSpec: Partial<SceneSpec> = {},
): { frame: PoseFrame; expected: Partial<Record<MeasurementName, number>> } {
  const body = { ...BODY, ...bodySpec };
  const scene = { ...SCENE, ...sceneSpec };
  const H = body.heightCm;
  const s = scene.pxPerCm;

  // Body coordinates in cm: x = 0 is the body centre, y = 0 the crown, y = H the floor.
  const g = {
    eyeY: 11.5,
    mouthY: 11.5 + 11.5 / 1.85,
    shoulderY: 0.19 * H,
    hipY: 0.48 * H,
    crotchY: H - body.inseamCm,
    footY: H - 8,
  };
  const torso = g.hipY - g.shoulderY;
  const level = (u: number) => g.shoulderY + u * torso;
  const { cm, shapes } =
    scene.view === "front" ? frontBody(body, scene, g, level) : sideBody(body, g, level);

  const cx = scene.width / 2;
  const landmarks: Landmark[] = Array.from({ length: 33 }, (_, i) => ({
    x: (cx + cm[i].x * s) / scene.width,
    y: (scene.top + cm[i].y * s) / scene.height,
    z: 0,
    visibility: scene.visibilityOverrides[i] ?? scene.visibility,
  }));
  // Side-on, the left and right sides of the body are separated in depth (world z).
  const halfDepthOffset = scene.view === "side" ? body.shoulderWidthCm / 200 : 0;
  const worldLandmarks: Landmark[] = Array.from({ length: 33 }, (_, i) => ({
    x: cm[i].x / 100,
    y: (cm[i].y - g.hipY) / 100,
    z: LEFT.has(i) ? halfDepthOffset : RIGHT.has(i) ? -halfDepthOffset : 0,
    visibility: landmarks[i].visibility,
  }));

  let mask: PoseFrame["mask"];
  if (scene.mask) {
    const mw = Math.round(scene.width * scene.maskScale);
    const mh = Math.round(scene.height * scene.maskScale);
    const data = new Float32Array(mw * mh);
    for (let row = 0; row < mh; row++) {
      for (let col = 0; col < mw; col++) {
        const p = {
          x: ((col + 0.5) / scene.maskScale - cx) / s,
          y: ((row + 0.5) / scene.maskScale - scene.top) / s,
        };
        if (shapes.some((inside) => inside(p))) data[row * mw + col] = 1;
      }
    }
    mask = { data, width: mw, height: mh };
  }

  const expected: Partial<Record<MeasurementName, number>> =
    scene.view === "front"
      ? {
          height: H * s,
          shoulderWidth: body.shoulderWidthCm * s,
          chestWidth: body.chestWidthCm * s,
          waistWidth: body.waistWidthCm * s,
          hipWidth: body.hipWidthCm * s,
          inseam: body.inseamCm * s,
          armLength: (body.upperArmCm + body.forearmCm) * s,
        }
      : {
          height: H * s,
          chestDepth: body.chestDepthCm * s,
          waistDepth: body.waistDepthCm * s,
          hipDepth: body.hipDepthCm * s,
        };

  return {
    frame: { width: scene.width, height: scene.height, landmarks, worldLandmarks, mask },
    expected,
  };
}

interface Geometry {
  eyeY: number;
  mouthY: number;
  shoulderY: number;
  hipY: number;
  crotchY: number;
  footY: number;
}

function frontBody(body: BodySpec, scene: SceneSpec, g: Geometry, level: (u: number) => number) {
  const H = body.heightCm;
  const halfShoulder = body.shoulderWidthCm / 2;
  const ankleX = scene.feetTogether ? 6 : 15;
  const angle = (scene.armAngleDeg * Math.PI) / 180;

  const arm = (side: 1 | -1) => {
    const shoulder = { x: side * halfShoulder, y: g.shoulderY };
    const dir = { x: side * Math.sin(angle), y: Math.cos(angle) };
    const elbow = {
      x: shoulder.x + dir.x * body.upperArmCm,
      y: shoulder.y + dir.y * body.upperArmCm,
    };
    const wrist = { x: elbow.x + dir.x * body.forearmCm, y: elbow.y + dir.y * body.forearmCm };
    const hand = { x: wrist.x + dir.x * 8, y: wrist.y + dir.y * 8 };
    return { shoulder, elbow, wrist, hand };
  };
  const arms = { left: arm(1), right: arm(-1) };

  // The person faces the camera, so their left side is on the image's right.
  const cm: Record<number, P> = {};
  const set = (i: number, x: number, y: number) => (cm[i] = { x, y });
  set(L.nose, 0, g.eyeY + 3);
  set(L.leftEyeInner, 1.8, g.eyeY);
  set(L.leftEye, 3.2, g.eyeY);
  set(L.leftEyeOuter, 4.6, g.eyeY);
  set(L.rightEyeInner, -1.8, g.eyeY);
  set(L.rightEye, -3.2, g.eyeY);
  set(L.rightEyeOuter, -4.6, g.eyeY);
  set(L.leftEar, 7.5, g.eyeY + 1);
  set(L.rightEar, -7.5, g.eyeY + 1);
  set(L.mouthLeft, 2.5, g.mouthY);
  set(L.mouthRight, -2.5, g.mouthY);
  for (const [a, ids] of [
    [arms.left, [L.leftShoulder, L.leftElbow, L.leftWrist, L.leftPinky, L.leftIndex, L.leftThumb]],
    [
      arms.right,
      [L.rightShoulder, L.rightElbow, L.rightWrist, L.rightPinky, L.rightIndex, L.rightThumb],
    ],
  ] as const) {
    set(ids[0], a.shoulder.x, a.shoulder.y);
    set(ids[1], a.elbow.x, a.elbow.y);
    set(ids[2], a.wrist.x, a.wrist.y);
    for (const i of ids.slice(3)) set(i, a.hand.x, a.hand.y);
  }
  set(L.leftHip, 9, g.hipY);
  set(L.rightHip, -9, g.hipY);
  set(L.leftKnee, (9 + ankleX) / 2, (g.hipY + H) / 2);
  set(L.rightKnee, -(9 + ankleX) / 2, (g.hipY + H) / 2);
  set(L.leftAnkle, ankleX, H - 7);
  set(L.rightAnkle, -ankleX, H - 7);
  set(L.leftHeel, ankleX, H);
  set(L.rightHeel, -ankleX, H);
  set(L.leftFootIndex, ankleX + 8, H - 1);
  set(L.rightFootIndex, -ankleX - 8, H - 1);

  // Torso half-widths are piecewise linear between these levels.
  const profile: Array<[number, number]> = [
    [g.shoulderY, halfShoulder + 3],
    [level(0.3), body.chestWidthCm / 2],
    [level(0.65), body.waistWidthCm / 2],
    [level(1.05), body.hipWidthCm / 2],
    [g.crotchY, (body.hipWidthCm / 2) * 0.97],
  ];
  const innerAtCrotch = scene.feetTogether ? 0 : 0.5;
  const inner = scene.feetTogether ? 0 : ankleX - 5;
  const leg = (side: 1 | -1): P[] => [
    { x: side * innerAtCrotch, y: g.crotchY },
    { x: side * (body.hipWidthCm / 2) * 0.97, y: g.crotchY },
    { x: side * (ankleX + 5), y: g.footY },
    { x: side * inner, y: g.footY },
  ];
  const foot =
    (side: 1 | -1): Shape =>
    (p) =>
      p.y >= g.footY && p.y <= H && side * p.x >= inner && side * p.x <= ankleX + 9;
  const shapes: Shape[] = [
    (p) => (p.x / 7.5) ** 2 + ((p.y - 11.5) / 11.5) ** 2 <= 1,
    (p) => Math.abs(p.x) <= 6 && p.y >= 20 && p.y <= g.shoulderY + 1,
    (p) => inPolygon(p, mirrored(profile)),
    (p) => inPolygon(p, leg(1)),
    (p) => inPolygon(p, leg(-1)),
    foot(1),
    foot(-1),
  ];
  for (const a of [arms.left, arms.right]) {
    shapes.push((p) => nearSegment(p, a.shoulder, a.elbow, 4.5));
    shapes.push((p) => nearSegment(p, a.elbow, a.wrist, 3.5));
    shapes.push((p) => nearSegment(p, a.wrist, a.hand, 3));
  }
  return { cm, shapes };
}

function sideBody(body: BodySpec, g: Geometry, level: (u: number) => number) {
  const H = body.heightCm;
  // Facing left: the front of the body points towards negative x. Left and right overlap.
  const cm: Record<number, P> = {};
  const pair = (left: number, right: number, x: number, y: number) => {
    cm[left] = { x: x - 1, y };
    cm[right] = { x: x + 1, y };
  };
  cm[L.nose] = { x: -9, y: g.eyeY + 3 };
  pair(L.leftEyeInner, L.rightEyeInner, -7, g.eyeY);
  pair(L.leftEye, L.rightEye, -6, g.eyeY);
  pair(L.leftEyeOuter, L.rightEyeOuter, -5, g.eyeY);
  pair(L.leftEar, L.rightEar, 0.5, g.eyeY + 1);
  pair(L.mouthLeft, L.mouthRight, -7.5, g.mouthY);
  pair(L.leftShoulder, L.rightShoulder, 0, g.shoulderY);
  pair(L.leftElbow, L.rightElbow, 1, g.shoulderY + body.upperArmCm);
  pair(L.leftWrist, L.rightWrist, 0, g.shoulderY + body.upperArmCm + body.forearmCm);
  for (const [left, right] of [
    [L.leftPinky, L.rightPinky],
    [L.leftIndex, L.rightIndex],
    [L.leftThumb, L.rightThumb],
  ]) {
    pair(left, right, -1, g.shoulderY + body.upperArmCm + body.forearmCm + 8);
  }
  pair(L.leftHip, L.rightHip, 0, g.hipY);
  pair(L.leftKnee, L.rightKnee, -2, (g.hipY + H) / 2);
  pair(L.leftAnkle, L.rightAnkle, 1, H - 7);
  pair(L.leftHeel, L.rightHeel, 4, H);
  pair(L.leftFootIndex, L.rightFootIndex, -14, H - 1);

  // Flat sections around the measured levels keep the expected depths exact.
  const profile: Array<[number, number]> = [
    [g.shoulderY, 11],
    [level(0.25), body.chestDepthCm / 2],
    [level(0.35), body.chestDepthCm / 2],
    [level(0.6), body.waistDepthCm / 2],
    [level(0.7), body.waistDepthCm / 2],
    [level(1.05), body.hipDepthCm / 2],
    [g.crotchY, (body.hipDepthCm / 2) * 0.95],
  ];
  const legs: P[] = [
    { x: -(body.hipDepthCm / 2) * 0.9, y: g.crotchY },
    { x: (body.hipDepthCm / 2) * 0.9, y: g.crotchY },
    { x: 5, y: g.footY },
    { x: -5, y: g.footY },
  ];
  const shapes: Shape[] = [
    (p) => ((p.x + 1.5) / 10) ** 2 + ((p.y - 11.5) / 11.5) ** 2 <= 1,
    (p) => Math.abs(p.x) <= 6 && p.y >= 20 && p.y <= g.shoulderY + 1,
    (p) => inPolygon(p, mirrored(profile)),
    (p) => inPolygon(p, legs),
    (p) => p.y >= g.footY && p.y <= H && p.x >= -14 && p.x <= 5,
  ];
  return { cm, shapes };
}

/** A closed outline from half-widths at given levels, symmetric around x = 0. */
function mirrored(profile: Array<[number, number]>): P[] {
  return [
    ...profile.map(([y, w]) => ({ x: w, y })),
    ...[...profile].reverse().map(([y, w]) => ({ x: -w, y })),
  ];
}

function inPolygon(p: P, polygon: P[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function nearSegment(p: P, a: P, b: P, radius: number): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) <= radius;
}
