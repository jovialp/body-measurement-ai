import { describe, expect, it } from "vitest";
import { parseCsv, summarize, toMarkdown } from "../benchmark/metrics.js";

describe("benchmark metrics", () => {
  it("parses the ground truth CSV, skipping comments and blank lines", () => {
    const rows = parseCsv("# comment\nid,heightCm,front\r\np01, 175 ,a.jpg\n\np02,,b.jpg\n");
    expect(rows).toEqual([
      { id: "p01", heightCm: "175", front: "a.jpg" },
      { id: "p02", heightCm: "", front: "b.jpg" },
    ]);
  });

  it("summarizes errors per measurement", () => {
    const summary = summarize([
      { id: "a", truth: { height: 170, inseam: 80 }, predicted: { height: 172, inseam: 79 } },
      { id: "b", truth: { height: 180 }, predicted: { height: 175, inseam: 81 } },
    ]);

    expect(summary).toEqual([
      {
        measurement: "height",
        n: 2,
        meanAbsoluteError: 3.5,
        meanError: -1.5,
        meanAbsolutePercentError: expect.closeTo(((2 / 170 + 5 / 180) / 2) * 100, 10) as number,
        within2cm: 0.5,
      },
      {
        measurement: "inseam",
        n: 1,
        meanAbsoluteError: 1,
        meanError: -1,
        meanAbsolutePercentError: 1.25,
        within2cm: 1,
      },
    ]);
    expect(toMarkdown(summary)).toContain("| height | 2 | 3.5 | -1.5 |");
  });
});
