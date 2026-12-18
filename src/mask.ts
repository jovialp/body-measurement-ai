/** A person-segmentation mask: one probability from 0 to 1 per pixel, row by row. */
export interface SilhouetteMask {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

export interface Span {
  left: number;
  right: number;
}

/**
 * Reads a segmentation mask in frame-pixel coordinates (the mask may have a different
 * resolution than the frame). Edges are located with sub-pixel precision by interpolating
 * where the probability crosses the threshold.
 */
export class MaskSampler {
  private readonly sx: number;
  private readonly sy: number;

  constructor(
    private readonly mask: SilhouetteMask,
    frameWidth: number,
    frameHeight: number,
    private readonly threshold = 0.5,
  ) {
    this.sx = mask.width / frameWidth;
    this.sy = mask.height / frameHeight;
  }

  /** Mask value at a frame-pixel position. Outside the mask reads as background. */
  valueAt(x: number, y: number): number {
    return this.v(Math.floor(x * this.sx), Math.floor(y * this.sy));
  }

  /**
   * The horizontal silhouette segment on the row through `y` that contains `x`, or the segment
   * nearest to it. Returns `null` when there's none, when it touches the frame border, or when it
   * extends more than `maxHalfWidth` frame pixels from `x`.
   */
  rowSpan(y: number, x: number, maxHalfWidth: number): Span | null {
    const row = Math.floor(y * this.sy);
    if (row < 0 || row >= this.mask.height) return null;
    const center = Math.floor(x * this.sx);
    const limit = maxHalfWidth * this.sx;
    const start = this.nearestInside(row, center, Math.max(2, Math.round(limit * 0.15)));
    if (start === null) return null;

    let left = start;
    while (this.inside(left - 1, row)) {
      left--;
      if (left <= 0 || center - left > limit) return null;
    }
    let right = start;
    while (this.inside(right + 1, row)) {
      right++;
      if (right >= this.mask.width - 1 || right - center > limit) return null;
    }

    const leftEdge = left - 0.5 + this.crossing(this.v(left - 1, row), this.v(left, row));
    const rightEdge = right + 1.5 - this.crossing(this.v(right + 1, row), this.v(right, row));
    return { left: leftEdge / this.sx, right: rightEdge / this.sx };
  }

  /**
   * Walks up from the row through `fromY` while any pixel between `x0` and `x1` is inside the
   * silhouette and returns the top edge. Returns `null` when the starting row is outside the
   * silhouette or when the silhouette reaches the top of the frame (the head is cut off).
   */
  topEdge(fromY: number, x0: number, x1: number): number | null {
    const c0 = Math.max(0, Math.floor(x0 * this.sx));
    const c1 = Math.min(this.mask.width - 1, Math.floor(x1 * this.sx));
    let row = Math.min(Math.floor(fromY * this.sy), this.mask.height - 1);
    if (c1 < c0 || row < 0) return null;

    let current = this.rowMax(row, c0, c1);
    if (current < this.threshold) return null;
    while (row > 0) {
      const above = this.rowMax(row - 1, c0, c1);
      if (above < this.threshold) return (row - 0.5 + this.crossing(above, current)) / this.sy;
      row--;
      current = above;
    }
    return null;
  }

  /**
   * Walks up the column through `x`, starting at a background pixel on the row through `fromY`,
   * and returns where the silhouette begins. Returns `null` if the start is already inside the
   * silhouette or nothing is found before `toY`.
   */
  firstInsideAbove(x: number, fromY: number, toY: number): number | null {
    const col = Math.floor(x * this.sx);
    let row = Math.min(Math.floor(fromY * this.sy), this.mask.height - 1);
    const stop = Math.max(0, Math.floor(toY * this.sy));
    if (this.inside(col, row)) return null;
    while (row - 1 >= stop) {
      const above = this.v(col, row - 1);
      if (above >= this.threshold) {
        return (row + 0.5 - this.crossing(this.v(col, row), above)) / this.sy;
      }
      row--;
    }
    return null;
  }

  private nearestInside(row: number, center: number, maxDistance: number): number | null {
    if (this.inside(center, row)) return center;
    for (let d = 1; d <= maxDistance; d++) {
      if (this.inside(center - d, row)) return center - d;
      if (this.inside(center + d, row)) return center + d;
    }
    return null;
  }

  private rowMax(row: number, c0: number, c1: number): number {
    let max = 0;
    for (let col = c0; col <= c1; col++) max = Math.max(max, this.v(col, row));
    return max;
  }

  /** Fraction of the way from an outside pixel centre to an inside one where the threshold is crossed. */
  private crossing(outside: number, inside: number): number {
    const delta = inside - outside;
    if (delta <= 1e-6) return 0.5;
    return Math.min(1, Math.max(0, (this.threshold - outside) / delta));
  }

  private inside(col: number, row: number): boolean {
    return this.v(col, row) >= this.threshold;
  }

  private v(col: number, row: number): number {
    if (col < 0 || row < 0 || col >= this.mask.width || row >= this.mask.height) return 0;
    return this.mask.data[row * this.mask.width + col];
  }
}
