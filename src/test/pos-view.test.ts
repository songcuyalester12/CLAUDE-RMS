import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  promoPercent,
  promoSavings,
  readShowPhotos,
  writeShowPhotos,
} from "@/features/pos/pos-view";

describe("the dish photo switch", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
  });

  it("shows photos until the device turns them off", () => {
    expect(readShowPhotos()).toBe(true);
    writeShowPhotos(false);
    expect(readShowPhotos()).toBe(false);
    writeShowPhotos(true);
    expect(readShowPhotos()).toBe(true);
  });

  it("still works when the browser keeps nothing", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(readShowPhotos()).toBe(true);
    expect(() => writeShowPhotos(false)).not.toThrow();
  });
});

describe("promo prices", () => {
  it("adds up what promo prices take off, without cancelled dishes", () => {
    expect(
      promoSavings([
        { price: 90, regularPrice: 100, cancelled: false },
        { price: 50, regularPrice: null, cancelled: false },
        { price: 10, regularPrice: 40, cancelled: true },
      ]),
    ).toBe(10);
  });

  it("says how much off a dish is", () => {
    expect(promoPercent({ price: 90, regularPrice: 100 })).toBe(10);
    expect(promoPercent({ price: 100, regularPrice: 100 })).toBe(0);
    expect(promoPercent({ price: 100, regularPrice: null })).toBe(0);
  });
});
