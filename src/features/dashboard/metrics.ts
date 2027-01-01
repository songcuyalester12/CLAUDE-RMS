import { addDays, formatRange, formatShortDay } from "@/lib/dates";
import {
  expenseCategories,
  type DailyRecord,
  type ExpenseKey,
  type Totals,
  type TrendPoint,
} from "./types";

function sum(records: DailyRecord[], pick: (record: DailyRecord) => number): number {
  return records.reduce((total, record) => total + pick(record), 0);
}

/**
 * Net sales = gross sales - discounts - refunds.
 * Net revenue = net sales - taxes.
 * Food cost % = ingredients / net revenue.
 * Operating profit = net revenue - all expenses, ingredients included.
 */
export function summarize(records: DailyRecord[]): Totals {
  const grossSales = sum(records, (r) => r.grossSales);
  const discounts = sum(records, (r) => r.discounts);
  const refunds = sum(records, (r) => r.refunds);
  const taxes = sum(records, (r) => r.taxes);
  const netSales = grossSales - discounts - refunds;
  const netRevenue = netSales - taxes;
  const expenses = Object.fromEntries(
    expenseCategories.map(({ key }) => [key, sum(records, (r) => r.expenses[key])]),
  ) as Record<ExpenseKey, number>;
  const totalExpenses = Object.values(expenses).reduce((total, value) => total + value, 0);

  return {
    grossSales,
    discounts,
    refunds,
    netSales,
    taxes,
    netRevenue,
    expenses,
    totalExpenses,
    operatingProfit: netRevenue - totalExpenses,
    foodCostPct: netRevenue > 0 ? (expenses.ingredients / netRevenue) * 100 : null,
    wastageCost: sum(records, (r) => r.wastageCost),
    cashShortage: sum(records, (r) => r.cashShortage),
    cashShortageCount: records.filter((r) => r.cashShortage > 0).length,
    inventoryDiscrepancyItems: sum(records, (r) => r.inventoryDiscrepancyItems),
    inventoryDiscrepancyCost: sum(records, (r) => r.inventoryDiscrepancyCost),
    cancelledCount: sum(records, (r) => r.cancelledCount),
    voidedCount: sum(records, (r) => r.voidedCount),
    voidedValue: sum(records, (r) => r.voidedValue),
  };
}

/** Percentage change, or null when there is nothing sensible to compare with. */
export function change(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

export function between(records: DailyRecord[], from: string, to: string): DailyRecord[] {
  return records.filter((r) => r.day >= from && r.day <= to);
}

/** Splits a date range into points of `size` days each. */
export function trendPoints(
  records: DailyRecord[],
  from: string,
  to: string,
  size: number,
): TrendPoint[] {
  const points: TrendPoint[] = [];
  for (let start = from; start <= to; start = addDays(start, size)) {
    const lastDay = addDays(start, size - 1);
    const end = lastDay > to ? to : lastDay;
    const totals = summarize(between(records, start, end));
    points.push({
      label: formatShortDay(start),
      period: formatRange(start, end),
      grossSales: totals.grossSales,
      netSales: totals.netSales,
      foodCostPct: totals.foodCostPct,
    });
  }
  return points;
}
