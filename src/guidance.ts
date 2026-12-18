import { angleFromVertical } from "./geometry.js";
import type { GuidanceCode, Point, View } from "./types.js";

export interface GuidanceInput {
  view: View;
  width: number;
  height: number;
  /** Visible landmarks, in frame pixels. */
  visiblePoints: readonly Point[];
  shoulders: Point;
  hips: Point;
  torso: number;
  shoulderWidth: number;
  crownY?: number;
  floorY?: number;
  armsOverlap: boolean;
  legsTogether: boolean;
  /** A thigh is far from vertical or a knee is bent, as in a lunge or a wide stance. */
  legsBent: boolean;
}

const EDGE_MARGIN = 0.01;
const MIN_BODY_FRACTION = 0.5;
const MAX_TILT_DEGREES = 10;
// Shoulder width divided by torso length: about 0.7 facing the camera, under 0.2 side-on.
const FRONT_MIN_RATIO = 0.45;
const SIDE_MAX_RATIO = 0.3;

/** Works out what the person or camera should change for a better measurement. */
export function poseGuidance(input: GuidanceInput): GuidanceCode[] {
  const { width, height, crownY, floorY } = input;
  const guidance = new Set<GuidanceCode>();
  const fullBody = crownY !== undefined && floorY !== undefined;

  const nearEdge = input.visiblePoints.some(
    (p) =>
      p.x < EDGE_MARGIN * width ||
      p.x > (1 - EDGE_MARGIN) * width ||
      p.y < EDGE_MARGIN * height ||
      p.y > (1 - EDGE_MARGIN) * height,
  );
  const ys = input.visiblePoints.map((p) => p.y);
  // When the head or feet are missing, the visible part of the body usually reaches the frame edge.
  const cutOff = !fullBody && (Math.min(...ys) < 0.25 * height || Math.max(...ys) > 0.75 * height);
  const crowded =
    (crownY !== undefined && crownY < 2 * EDGE_MARGIN * height) ||
    (floorY !== undefined && floorY > (1 - 2 * EDGE_MARGIN) * height);

  if (!fullBody) guidance.add("FULL_BODY_NOT_VISIBLE");
  if (nearEdge || cutOff || crowded) guidance.add("STEP_BACK");
  else if (fullBody && floorY - crownY < MIN_BODY_FRACTION * height) guidance.add("STEP_CLOSER");

  const ratio = input.shoulderWidth / input.torso;
  if (input.view === "front" && ratio < FRONT_MIN_RATIO) guidance.add("FACE_CAMERA");
  if (input.view === "side" && ratio > SIDE_MAX_RATIO) guidance.add("TURN_SIDEWAYS");

  if (angleFromVertical(input.shoulders, input.hips) > MAX_TILT_DEGREES || input.legsBent) {
    guidance.add("STAND_STRAIGHT");
  }

  if (input.view === "front" && input.armsOverlap) guidance.add("ARMS_AWAY_FROM_BODY");
  if (input.view === "front" && input.legsTogether) guidance.add("STAND_FEET_APART");
  return [...guidance];
}
