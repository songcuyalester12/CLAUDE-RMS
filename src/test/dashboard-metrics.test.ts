import { describe, expect, it } from "vitest";

import type { AccessBranch } from "@/features/access/access";
import { getDashboardData } from "@/features/dashboard/dashboard-service";
import { summarize } from "@/features/dashboard/metrics";
import type { DailyRecord } from "@/features/dashboard/types";
import { manilaToday } from "@/lib/dates";
import { peso } from "@/lib/format";
import { includedTax } from "@/lib/tax";

const record: DailyRecord = {
  day: "2026-12-30",
  branchId: "a",
  grossSales: 11_000,
  discounts: 800,
  refunds: 200,
  taxes: 0,
  expenses: {
    ingredients: 3_200,
    payroll: 2_000,
    rent: 1_000,
    utilities: 500,
    supplies: 300,
    other: 0,
  },
  wastageCost: 100,
  cashShortage: 50,
  inventoryDiscrepancyItems: 1,
  inventoryDiscrepancyCost: 400,
  cancelledCount: 2,
  voidedCount: 1,
  voidedValue: 250,
};

function branch(id: string, registration: "vat" | "non-vat"): AccessBranch {
  return {
    id,
    name: "Main Branch",
    isActive: true,
    restaurantId: id,
    restaurantName: id,
    tax: { registration, vatRatePct: 12 },
    targetFoodCostPct: 32,
    wastageLimitPct: 2,
  };
}
const branches = [branch("a", "vat"), branch("b", "non-vat")];

describe("dashboard figures", () => {
  it("computes net sales, food cost and operating profit", () => {
    const totals = summarize([record]);
    expect(totals.netSales).toBe(10_000);
    expect(totals.foodCostPct).toBeCloseTo(32);
    expect(totals.totalExpenses).toBe(7_000);
    expect(totals.operatingProfit).toBe(3_000);
  });

  it("takes 12% VAT out of net revenue, and nothing for a non-VAT business", () => {
    const vat = includedTax(11_200, { registration: "vat", vatRatePct: 12 });
    expect(vat).toBeCloseTo(1_200);
    expect(includedTax(11_200, { registration: "non-vat", vatRatePct: 12 })).toBe(0);
    const totals = summarize([{ ...record, grossSales: 12_200, taxes: vat }]);
    expect(totals.netSales).toBe(11_200);
    expect(totals.netRevenue).toBeCloseTo(10_000);
    expect(totals.foodCostPct).toBeCloseTo(32);
  });

  it("adds the branches up to the all-branches total", () => {
    const source = {
      records: ["a", "b"].map((branchId) => ({ ...record, branchId, day: "2026-12-30" })),
      topItems: ["a", "b"].map((branchId) => ({
        branchId,
        name: "Halo-halo",
        quantity: 2,
        sales: 200,
      })),
      pending: [{ branchId: "b", count: 3, amount: 900 }],
      alerts: [],
      payrollHidden: false,
    };
    const data = (id?: string) =>
      getDashboardData(id ? { branch: id } : {}, branches, source, "2026-12-30");
    const total = (id?: string) => data(id).period.netSales;
    expect(total("a")).toBeGreaterThan(0);
    expect(total("a") + total("b")).toBe(total());
    // The same dish sold in two branches is one line when both are shown.
    expect(data().topItems).toEqual([{ name: "Halo-halo", quantity: 4, sales: 400 }]);
    expect(data("a").pendingPurchases).toEqual({ count: 0, amount: 0 });
    expect(data("b").pendingPurchases).toEqual({ count: 3, amount: 900 });
  });

  it("uses the Manila calendar day and pesos", () => {
    expect(manilaToday(new Date("2026-12-30T16:30:00Z"))).toBe("2026-12-31");
    expect(peso(1234567)).toBe("₱1,234,567");
  });
});
