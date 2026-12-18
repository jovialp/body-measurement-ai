import type { SizeChart } from "./sizing.js";

const range = (min: number, max: number) => ({ min, max });

/**
 * An illustrative unisex T-shirt chart in centimetres, for demos and tests. It isn't any brand's
 * real chart: use your garments' own charts for recommendations.
 */
export const SAMPLE_SIZE_CHART: SizeChart = {
  name: "Sample unisex T-shirt (illustrative, not a real brand's chart)",
  garment: "tops",
  unit: "cm",
  sizes: [
    {
      label: "XS",
      measurements: { chest: range(80, 86), waist: range(64, 70), hip: range(84, 90) },
    },
    {
      label: "S",
      measurements: { chest: range(86, 94), waist: range(70, 78), hip: range(90, 98) },
    },
    {
      label: "M",
      measurements: { chest: range(94, 102), waist: range(78, 86), hip: range(98, 106) },
    },
    {
      label: "L",
      measurements: { chest: range(102, 110), waist: range(86, 94), hip: range(106, 114) },
    },
    {
      label: "XL",
      measurements: { chest: range(110, 118), waist: range(94, 104), hip: range(114, 122) },
    },
    {
      label: "XXL",
      measurements: { chest: range(118, 128), waist: range(104, 116), hip: range(122, 132) },
    },
  ],
};
