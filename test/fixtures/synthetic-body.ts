import { LANDMARK as L } from "../../src/landmarks.js";
import type { PoseFrame } from "../../src/measure.js";
import type { Landmark, MeasurementName } from "../../src/types.js";

/** True body dimensions in centimetres. Widths are front-view silhouette widths. */
export interface BodySpec {
  heightCm: number;
  shoulderWidthCm: number;
  chestWidthCm: number;
  waistWidthCm: number;
  hipWidthCm: number;
  inseamCm: number;
  upperArmCm: number;
  forearmCm: number;
}

export interface SceneSpec {
  width: number;
  height: number;
  pxPerCm: number;
  /** Frame row of the crown of the head. */
  top: number;
  /** Arm angle away from the body, in degrees. Small angles make the arms touch the torso. */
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
  inseamCm: 80,
  upperArmCm: 30,
  forearmCm: 26,
};

const SCENE: SceneSpec = {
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

/**
 * Renders a front-facing person in an A-pose: the 33 landmarks, world landmarks and a binary
 * segmentation mask, plus the expected pixel measurements.
 */
export function syntheticFrame(
  bodySpec: Partial<BodySpec> = {},
  sceneSpec: Partial<SceneSpec> = {},
): { frame: PoseFrame; expected: Record<MeasurementName, number> } {
  const body = { ...BODY, ...bodySpec };
  const scene = { ...SCENE, ...sceneSpec };
  const H = body.heightCm;

  // Body coordinates in cm: x = 0 is the body centre, y = 0 the crown, y = H the floor.
  const eyeY = 11.5;
  const mouthY = eyeY + 11.5 / 1.85;
  const shoulderY = 0.19 * H;
  const hipY = 0.48 * H;
  const torso = hipY - shoulderY;
  const crotchY = H - body.inseamCm;
  const halfShoulder = body.shoulderWidthCm / 2;
  const ankleX = scene.feetTogether ? 6 : 15;
  const angle = (scene.armAngleDeg * Math.PI) / 180;

  const arm = (side: 1 | -1) => {
    const shoulder = { x: side * halfShoulder, y: shoulderY };
    const dir = { x: side * Math.sin(angle), y: Math.cos(angle) };
    const elbow = {
      x: shoulder.x + dir.x * body.upperArmCm,
      y: shoulder.y + dir.y * body.upperArmCm,
    };
    const wrist = { x: elbow.x + dir.x * body.forearmCm, y: elbow.y + dir.y * body.forearmCm };
    const hand = { x: wrist.x + dir.x * 8, y: wrist.y + dir.y * 8 };
    return { shoulder, elbow, wrist, hand };
  };
  const leftArm = arm(1);
  const rightArm = arm(-1);

  // Landmark positions in cm. The person faces the camera, so their left is on the image's right.
  const cm: Record<number, P> = {};
  const set = (i: number, x: number, y: number) => (cm[i] = { x, y });
  set(L.nose, 0, eyeY + 3);
  set(L.leftEyeInner, 1.8, eyeY);
  set(L.leftEye, 3.2, eyeY);
  set(L.leftEyeOuter, 4.6, eyeY);
  set(L.rightEyeInner, -1.8, eyeY);
  set(L.rightEye, -3.2, eyeY);
  set(L.rightEyeOuter, -4.6, eyeY);
  set(L.leftEar, 7.5, eyeY + 1);
  set(L.rightEar, -7.5, eyeY + 1);
  set(L.mouthLeft, 2.5, mouthY);
  set(L.mouthRight, -2.5, mouthY);
  const armIds = [
    [leftArm, [L.leftShoulder, L.leftElbow, L.leftWrist, L.leftPinky, L.leftIndex, L.leftThumb]],
    [
      rightArm,
      [L.rightShoulder, L.rightElbow, L.rightWrist, L.rightPinky, L.rightIndex, L.rightThumb],
    ],
  ] as const;
  for (const [a, ids] of armIds) {
    set(ids[0], a.shoulder.x, a.shoulder.y);
    set(ids[1], a.elbow.x, a.elbow.y);
    set(ids[2], a.wrist.x, a.wrist.y);
    for (const i of ids.slice(3)) set(i, a.hand.x, a.hand.y);
  }
  set(L.leftHip, 9, hipY);
  set(L.rightHip, -9, hipY);
  set(L.leftKnee, (9 + ankleX) / 2, (hipY + H) / 2);
  set(L.rightKnee, -(9 + ankleX) / 2, (hipY + H) / 2);
  set(L.leftAnkle, ankleX, H - 7);
  set(L.rightAnkle, -ankleX, H - 7);
  set(L.leftHeel, ankleX, H);
  set(L.rightHeel, -ankleX, H);
  set(L.leftFootIndex, ankleX + 8, H - 1);
  set(L.rightFootIndex, -ankleX - 8, H - 1);

  const s = scene.pxPerCm;
  const cx = scene.width / 2;
  const toPx = (p: P): P => ({ x: cx + p.x * s, y: scene.top + p.y * s });

  const landmarks: Landmark[] = Array.from({ length: 33 }, (_, i) => {
    const p = toPx(cm[i]);
    return {
      x: p.x / scene.width,
      y: p.y / scene.height,
      z: 0,
      visibility: scene.visibilityOverrides[i] ?? scene.visibility,
    };
  });
  const worldLandmarks: Landmark[] = Array.from({ length: 33 }, (_, i) => ({
    x: cm[i].x / 100,
    y: (cm[i].y - hipY) / 100,
    z: 0,
    visibility: landmarks[i].visibility,
  }));

  // Silhouette in body coordinates: torso widths are piecewise linear between these rows.
  const at = (u: number) => shoulderY + u * torso;
  const profile: Array<[number, number]> = [
    [shoulderY, halfShoulder + 3],
    [at(0.3), body.chestWidthCm / 2],
    [at(0.65), body.waistWidthCm / 2],
    [at(1.05), body.hipWidthCm / 2],
    [crotchY, (body.hipWidthCm / 2) * 0.97],
  ];
  const torsoPolygon: P[] = [
    ...profile.map(([y, w]) => ({ x: w, y })),
    ...[...profile].reverse().map(([y, w]) => ({ x: -w, y })),
  ];
  const footY = H - 8;
  const innerAtCrotch = scene.feetTogether ? 0 : 0.5;
  const innerAtFoot = scene.feetTogether ? 0 : ankleX - 5;
  const leg = (side: 1 | -1): P[] => [
    { x: side * innerAtCrotch, y: crotchY },
    { x: side * (body.hipWidthCm / 2) * 0.97, y: crotchY },
    { x: side * (ankleX + 5), y: footY },
    { x: side * innerAtFoot, y: footY },
  ];
  const foot = (side: 1 | -1): Shape => {
    const inner = scene.feetTogether ? 0 : ankleX - 5;
    return (p) => p.y >= footY && p.y <= H && side * p.x >= inner && side * p.x <= ankleX + 9;
  };
  const shapes: Shape[] = [
    (p) => (p.x / 7.5) ** 2 + ((p.y - 11.5) / 11.5) ** 2 <= 1,
    (p) => Math.abs(p.x) <= 6 && p.y >= 20 && p.y <= shoulderY + 1,
    (p) => inPolygon(p, torsoPolygon),
    (p) => inPolygon(p, leg(1)),
    (p) => inPolygon(p, leg(-1)),
    foot(1),
    foot(-1),
  ];
  for (const a of [leftArm, rightArm]) {
    shapes.push((p) => nearSegment(p, a.shoulder, a.elbow, 4.5));
    shapes.push((p) => nearSegment(p, a.elbow, a.wrist, 3.5));
    shapes.push((p) => nearSegment(p, a.wrist, a.hand, 3));
  }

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

  return {
    frame: { width: scene.width, height: scene.height, landmarks, worldLandmarks, mask },
    expected: {
      height: H * s,
      shoulderWidth: body.shoulderWidthCm * s,
      chestWidth: body.chestWidthCm * s,
      waistWidth: body.waistWidthCm * s,
      hipWidth: body.hipWidthCm * s,
      inseam: body.inseamCm * s,
      armLength: (body.upperArmCm + body.forearmCm) * s,
    },
  };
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
