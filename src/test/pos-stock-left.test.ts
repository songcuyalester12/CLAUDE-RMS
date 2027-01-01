import { describe, expect, it } from "vitest";

import { servingsLeft } from "@/features/pos/stock-left";

const dish = { sizeId: "a", left: 5, leftTakeout: 2 };

describe("servings left on the screen", () => {
  it("takes off what is on the order but not yet sent", () => {
    expect(servingsLeft(dish, "dine_in", [{ sizeId: "a" }, { sizeId: "b" }])).toBe(4);
  });

  it("uses the takeout number for takeout and delivery", () => {
    expect(servingsLeft(dish, "takeout", [])).toBe(2);
    expect(servingsLeft(dish, "delivery", [])).toBe(2);
  });

  it("never goes below zero, and shows nothing when not counted", () => {
    expect(servingsLeft({ ...dish, left: 1 }, "dine_in", [{ sizeId: "a" }, { sizeId: "a" }])).toBe(
      0,
    );
    expect(servingsLeft({ ...dish, left: null }, "dine_in", [])).toBeNull();
  });
});
