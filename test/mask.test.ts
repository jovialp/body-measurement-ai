import { describe, expect, it } from "vitest";
import { MaskSampler } from "../src/mask.js";

const row = (...data: number[]) => ({ data, width: data.length, height: 1 });
const column = (...data: number[]) => ({ data, width: 1, height: data.length });

describe("MaskSampler", () => {
  it("locates soft edges with sub-pixel precision", () => {
    const mask = row(0, 0, 0.25, 0.75, 1, 1, 0.75, 0.25, 0, 0);
    expect(new MaskSampler(mask, 10, 1).rowSpan(0.5, 5, 10)).toEqual({ left: 3, right: 7 });
  });

  it("converts between mask and frame coordinates", () => {
    expect(new MaskSampler(row(0, 1, 1, 0), 8, 2).rowSpan(1, 4, 10)).toEqual({ left: 2, right: 6 });
  });

  it("rejects spans that touch the frame border or exceed the maximum width", () => {
    expect(new MaskSampler(row(1, 1, 1, 0), 4, 1).rowSpan(0.5, 1, 10)).toBeNull();
    expect(new MaskSampler(row(0, 1, 1, 1, 1, 1, 0), 7, 1).rowSpan(0.5, 3, 1)).toBeNull();
  });

  it("finds the top edge, unless the silhouette reaches the top of the frame", () => {
    expect(new MaskSampler(column(0, 0, 1, 1, 1), 1, 5).topEdge(4.5, 0, 0.5)).toBe(2);
    expect(new MaskSampler(column(1, 1, 1, 1, 1), 1, 5).topEdge(4.5, 0, 0.5)).toBeNull();
  });

  it("finds where the silhouette begins above a gap", () => {
    expect(new MaskSampler(column(1, 1, 0, 0, 0), 1, 5).firstInsideAbove(0.5, 4.5, 0)).toBe(2);
    expect(new MaskSampler(column(1, 1, 1, 1, 1), 1, 5).firstInsideAbove(0.5, 4.5, 0)).toBeNull();
  });
});
