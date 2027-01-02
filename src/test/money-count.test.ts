import { describe, expect, it } from "vitest";

import { countRows, countSlip, countTotal } from "@/features/pos/money-count";
import { textLines } from "@/features/printing/escpos";

describe("money counter", () => {
  it("adds bills and coins without losing centavos", () => {
    expect(countTotal({ "1000": "2", "20": "3", "0.25": "3" })).toBe(2060.75);
    expect(countTotal({})).toBe(0);
    // Half a bill or a negative count is a typing mistake, not money.
    expect(countTotal({ "100": "1.5", "50": "-2", "10": "x" })).toBe(0);
  });

  it("lists only what was counted, largest first", () => {
    expect(countRows({ "5": "4", "500": "1", "1": "0" })).toEqual([
      { value: 500, count: 1, amount: 500 },
      { value: 5, count: 4, amount: 20 },
    ]);
  });

  it("prints a slip that fits small paper, with the system amount and the difference", () => {
    const lines = textLines(
      countSlip({
        restaurant: "Ricardo's Cuisine",
        title: "Daily cash check, 2027-01-02",
        by: "Ana",
        at: new Date("2027-01-02T06:00:00Z"),
        counts: { "500": "2", "0.25": "2" },
        expected: 1100,
      }),
      32,
    );
    expect(lines.every((line) => line.length <= 32)).toBe(true);
    const slip = lines.join("\n");
    expect(slip).toMatch(/500 x 2 +1,000\.00/);
    expect(slip).toMatch(/25 sentimo x 2 +0\.50/);
    expect(slip).toMatch(/TOTAL +P1,000\.50/);
    expect(slip).toMatch(/System says +P1,100\.00/);
    expect(slip).toMatch(/Short +P99\.50/);
    expect(slip).toContain("Signature");
  });
});
