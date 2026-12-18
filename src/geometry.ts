import type { Point } from "./types.js";

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** The point at fraction `t` of the way from `a` to `b`. `t` may be outside `[0, 1]`. */
export function lerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Angle between the segment from `a` to `b` and straight down, in degrees (0–180). */
export function angleFromVertical(a: Point, b: Point): number {
  return (Math.atan2(Math.abs(b.x - a.x), b.y - a.y) * 180) / Math.PI;
}

/** How far the joint at `b` is bent, in degrees: 0 when `a`, `b` and `c` lie on a straight line. */
export function bendAngle(a: Point, b: Point, c: Point): number {
  const ab = Math.atan2(a.y - b.y, a.x - b.x);
  const cb = Math.atan2(c.y - b.y, c.x - b.x);
  const between = Math.abs(((ab - cb) * 180) / Math.PI) % 360;
  return 180 - Math.min(between, 360 - between);
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
