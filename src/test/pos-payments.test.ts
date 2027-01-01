import { describe, expect, it } from "vitest";

import { splitEqually } from "@/features/pos/payments";

describe("splitting a total equally", () => {
  it("adds back up to the total, with the spare centavos on the first shares", () => {
    expect(splitEqually(100, 3)).toEqual([33.34, 33.33, 33.33]);
    expect(splitEqually(0.05, 3)).toEqual([0.02, 0.02, 0.01]);
    expect(splitEqually(200, 2)).toEqual([100, 100]);
  });
});
