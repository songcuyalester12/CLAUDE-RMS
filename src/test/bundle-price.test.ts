import { describe, expect, it } from "vitest";

import { normalTotal, priceLess } from "@/features/menu/bundle-price";

const prices: Record<string, number> = { rice: 40, buffalo: 10, garlic: 12 };
const priceOf = (id: string) => prices[id] ?? null;

describe("bundle price", () => {
  it("adds the fixed dishes and each choice at its cheapest flavor", () => {
    const choices = [{ picks: 2, perPick: 6, sizeIds: ["garlic", "buffalo"] }];
    expect(normalTotal([{ sizeId: "rice", quantity: 1 }], choices, priceOf)).toBe(160);
  });
  it("shows nothing when a dish has no price yet", () => {
    expect(normalTotal([{ sizeId: "new", quantity: 1 }], [], priceOf)).toBeNull();
    expect(normalTotal([], [], priceOf)).toBeNull();
  });
  it("takes a percent or an amount off", () => {
    expect(priceLess.percent(160, 10)).toBe(144);
    expect(priceLess.amount(160, 20.5)).toBe(139.5);
  });
});
