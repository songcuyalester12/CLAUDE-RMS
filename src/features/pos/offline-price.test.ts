import { describe, expect, it } from "vitest";

import { priceSale, type PriceLine } from "./offline-price";

const vat = { vatRegistered: true, vatRate: 12, servicePct: 10 };
const dish = (over: Partial<PriceLine> = {}): PriceLine => ({
  id: "a",
  price: 112,
  regularPrice: null,
  isCombo: false,
  discounted: false,
  ...over,
});

describe("priceSale", () => {
  it("adds VAT inside the price and service charge for dine-in", () => {
    expect(priceSale([dish()], vat, "dine_in")).toMatchObject({
      subtotal: 112,
      discount: 0,
      vat: 12,
      service: 11.2,
      total: 123.2,
    });
  });

  it("has no service charge on takeout", () => {
    expect(priceSale([dish()], vat, "takeout").total).toBe(112);
  });

  it("gives seniors 20% off the price without VAT", () => {
    const result = priceSale([dish({ discounted: true })], vat, "takeout");
    expect(result.lines[0]).toEqual({ id: "a", amount: 80, vat: 0, applied: "statutory" });
    expect(result.discount).toBe(32);
  });

  it("keeps the promo price when it is lower than the senior price", () => {
    const result = priceSale(
      [dish({ price: 70, regularPrice: 112, discounted: true })],
      vat,
      "takeout",
    );
    expect(result.lines[0]).toMatchObject({ amount: 70, applied: "promo" });
  });

  it("gives no senior discount on a bundle", () => {
    const result = priceSale([dish({ isCombo: true, discounted: true })], vat, "takeout");
    expect(result.lines[0]).toMatchObject({ amount: 112, applied: "promo" });
  });
});
