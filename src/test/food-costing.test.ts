import { describe, expect, it } from "vitest";

import { profitability } from "@/features/costing/profit";
import { expectedFinish, recipeCost, stockQuantity } from "@/features/recipes/recipe-cost";

const nonVat = { registration: "non-vat", vatRatePct: 12 } as const;
const vat = { registration: "vat", vatRatePct: 12 } as const;

describe("profitability", () => {
  it("measures cost against the selling price", () => {
    const result = profitability({
      price: 200,
      tax: nonVat,
      food: 64,
      packaging: 6,
      targetPct: 32,
    });
    expect(result).toMatchObject({ net: 200, foodPct: 32, directPct: 35, contribution: 130 });
    expect(result.overTarget).toBe(false);
  });

  it("leaves VAT out of revenue, and adds it to the recommended price", () => {
    const result = profitability({ price: 224, tax: vat, food: 70, packaging: 10, targetPct: 32 });
    expect(result.net).toBeCloseTo(200, 9);
    expect(result.foodPct).toBeCloseTo(35, 9);
    expect(result.contribution).toBeCloseTo(120, 9);
    expect(result.overTarget).toBe(true);
    // 70 / 32% is 218.75 before VAT, 245 with it.
    expect(result.recommendedPrice).toBe(245);
  });

  it("gives no percentage or profit when a cost is missing", () => {
    expect(
      profitability({ price: 200, tax: nonVat, food: null, packaging: 0, targetPct: 32 }),
    ).toMatchObject({ foodPct: null, directPct: null, contribution: null, recommendedPrice: null });
  });
});

describe("recipe costs while typing", () => {
  const line = (ingredientId: string, baseQuantity: number, extra = {}) => ({
    ingredientId,
    name: ingredientId,
    baseQuantity,
    isPackaging: false,
    takeoutOnly: false,
    ...extra,
  });

  it("matches the database: 1,600 g after 20% trimming takes 2 kg", () => {
    const pork = stockQuantity(1600, 0.001, 20);
    expect(pork).toBe(2);
    const lines = [
      line("Pork", pork),
      line("Soy sauce", 0.5),
      line("Box", 1, { isPackaging: true, takeoutOnly: true }),
    ];
    expect(recipeCost(lines, { Pork: 300, "Soy sauce": 80, Box: 5 })).toEqual({
      food: 640,
      packagingDineIn: 0,
      packagingTakeout: 5,
      missing: [],
    });
  });

  it("names a missing cost instead of counting it as free", () => {
    expect(recipeCost([line("Pork", 2), line("Vinegar", 1)], { Pork: 300 })).toMatchObject({
      food: null,
      missing: ["Vinegar"],
    });
  });

  it("expects 8 kg from 10 kg at an 80% cooking yield", () => {
    const parts = [
      { quantity: 9500, unit: "g" },
      { quantity: 0.5, unit: "L" },
      { quantity: 3, unit: "pcs" },
    ] as const;
    expect(expectedFinish(parts, 80)).toBe(8);
  });
});
