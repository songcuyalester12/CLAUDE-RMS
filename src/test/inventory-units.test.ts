import { describe, expect, it } from "vitest";

import { toBase, unitFactor, usableUnits, type UnitSetup } from "@/features/inventory/units";

const rice: UnitSetup = { baseUnit: "kg", purchaseUnit: "sack", unitsPerPurchase: 25 };

describe("unit conversions on screen", () => {
  it("counts one sack of rice as 25 kg", () => {
    expect(toBase(rice, 2, "sack")).toBe(50);
  });

  it("knows grams and kilograms without being told", () => {
    expect(toBase(rice, 1500, "g")).toBe(1.5);
    expect(usableUnits(rice)).toEqual(["kg", "g", "sack"]);
  });

  it("offers no conversion between unrelated units", () => {
    expect(unitFactor(rice, "box")).toBeNull();
  });
});
