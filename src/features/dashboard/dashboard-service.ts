import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { ALL_BRANCHES } from "@/config/business";
import { branchLabel, type AccessBranch } from "@/features/access/access";
import {
  addDays,
  daySpan,
  formatMonth,
  formatShortMonth,
  manilaToday,
  shiftMonth,
  startOfMonth,
} from "@/lib/dates";
import { call } from "@/lib/database";
import { resolveRange, type DashboardSearch } from "@/lib/date-range";
import { between, change, summarize, trendPoints } from "./metrics";
import type { DashboardBranch, DashboardData, MenuItemSales, MonthPoint } from "./types";

const MONTHS_SHOWN = 12;
const MIN_TREND_DAYS = 7;
const MAX_DAILY_POINTS = 45;

const amount = z.coerce.number();
const sourceSchema = z.object({
  records: z.array(
    z.object({
      day: z.string(),
      branchId: z.string(),
      grossSales: amount,
      discounts: amount,
      refunds: amount,
      taxes: amount,
      expenses: z.object({
        ingredients: amount,
        payroll: amount,
        rent: amount,
        utilities: amount,
        supplies: amount,
        other: amount,
      }),
      wastageCost: amount,
      cashShortage: amount,
      inventoryDiscrepancyItems: amount,
      inventoryDiscrepancyCost: amount,
      cancelledCount: amount,
      voidedCount: amount,
      voidedValue: amount,
    }),
  ),
  topItems: z.array(
    z.object({ branchId: z.string(), name: z.string(), quantity: amount, sales: amount }),
  ),
  pending: z.array(z.object({ branchId: z.string(), count: amount, amount })),
  alerts: z.array(
    z.object({
      id: z.string(),
      branchId: z.string(),
      level: z.enum(["urgent", "warning", "info"]),
      kind: z.string(),
      detail: z.string(),
      when: z.string(),
      moduleId: z.enum(["inventory", "point-of-sale", "purchasing"]),
    }),
  ),
  payrollHidden: z.boolean(),
});
export type DashboardSource = z.infer<typeof sourceSchema>;

const earliest = (today: string) => shiftMonth(today, -MONTHS_SHOWN);

/** A year of figures, and the best sellers of the chosen dates. */
export function dashboardQuery(search: DashboardSearch, today: string = manilaToday()) {
  const from = earliest(today);
  const range = resolveRange(search, today, from);
  return queryOptions({
    queryKey: ["pos", "dashboard", today, range.from, range.to],
    queryFn: async () =>
      sourceSchema.parse(
        await call("dashboard_data", {
          _from: from,
          _to: today,
          _top_from: range.from,
          _top_to: range.to,
        }),
      ),
  });
}

function bestSellers(items: DashboardSource["topItems"]): MenuItemSales[] {
  const byName = new Map<string, MenuItemSales>();
  for (const { name, quantity, sales } of items) {
    const known = byName.get(name) ?? { name, quantity: 0, sales: 0 };
    byName.set(name, { name, quantity: known.quantity + quantity, sales: known.sales + sales });
  }
  return [...byName.values()]
    .sort((a, b) => b.quantity - a.quantity || b.sales - a.sales)
    .slice(0, 6);
}

/** Everything the dashboard shows, for the branches and dates chosen. */
export function getDashboardData(
  search: DashboardSearch,
  accessBranches: AccessBranch[],
  source: DashboardSource,
  today: string = manilaToday(),
): DashboardData {
  const active = accessBranches.filter((branch) => branch.isActive);
  const branches: DashboardBranch[] = active.map((branch) => ({
    id: branch.id,
    label: branchLabel(branch, active),
    tax: branch.tax,
    targetFoodCostPct: branch.targetFoodCostPct,
    wastageLimitPct: branch.wastageLimitPct,
  }));
  const known = branches.find((branch) => branch.id === search.branch);
  const shown = known ? [known] : branches;
  const branchId = known?.id ?? ALL_BRANCHES;
  const inBranch = (item: { branchId: string }) =>
    shown.some((branch) => branch.id === item.branchId);

  const earliestDay = earliest(today);
  const range = resolveRange(search, today, earliestDay);
  const records = source.records.filter(inBranch);

  const totalsFor = (from: string, to: string) => summarize(between(records, from, to));

  const todayTotals = totalsFor(today, today);
  const lastWeek = addDays(today, -7);

  const monthFrom = startOfMonth(today);
  const lastMonthFrom = shiftMonth(today, -1);
  const lastMonthSameDay = addDays(lastMonthFrom, daySpan(monthFrom, today) - 1);
  const lastMonthTo = lastMonthSameDay < monthFrom ? lastMonthSameDay : addDays(monthFrom, -1);
  const monthSales = totalsFor(monthFrom, today).grossSales;

  const period = totalsFor(range.from, range.to);
  const days = daySpan(range.from, range.to);
  const previousFrom = addDays(range.from, -days);
  const previous =
    previousFrom >= earliestDay ? totalsFor(previousFrom, addDays(range.from, -1)) : null;

  // A single day makes no trend, so short ranges show the week that ends on their last day.
  const trendFrom = days < MIN_TREND_DAYS ? addDays(range.to, 1 - MIN_TREND_DAYS) : range.from;
  const weekly = days > MAX_DAILY_POINTS;

  const months: MonthPoint[] = [];
  for (let offset = MONTHS_SHOWN - 1; offset >= 0; offset--) {
    const from = shiftMonth(today, -offset);
    const to = offset === 0 ? today : addDays(shiftMonth(today, 1 - offset), -1);
    months.push({
      label: formatShortMonth(from),
      period: formatMonth(from),
      grossSales: totalsFor(from, to).grossSales,
      isCurrent: offset === 0,
    });
  }

  const pending = source.pending.filter(inBranch);

  return {
    today,
    earliestDay,
    branches,
    branchId,
    // Restaurants with different targets are averaged when shown together.
    targetFoodCostPct:
      shown.reduce((total, branch) => total + branch.targetFoodCostPct, 0) / (shown.length || 1),
    range,
    todayTotals,
    todayChange: change(todayTotals.grossSales, totalsFor(lastWeek, lastWeek).grossSales),
    monthSales,
    monthFrom,
    monthChange: change(monthSales, totalsFor(lastMonthFrom, lastMonthTo).grossSales),
    period,
    expensesChange: previous && change(period.totalExpenses, previous.totalExpenses),
    profitChange: previous && change(period.operatingProfit, previous.operatingProfit),
    pendingPurchases: {
      count: pending.reduce((total, waiting) => total + waiting.count, 0),
      amount: pending.reduce((total, waiting) => total + waiting.amount, 0),
    },
    trend: trendPoints(
      records,
      trendFrom < earliestDay ? earliestDay : trendFrom,
      range.to,
      weekly ? 7 : 1,
    ),
    trendUnit: weekly ? "week" : "day",
    trendRange: { from: trendFrom < earliestDay ? earliestDay : trendFrom, to: range.to },
    week: trendPoints(records, addDays(today, -6), today, 1),
    months,
    topItems: bestSellers(source.topItems.filter(inBranch)),
    alerts: source.alerts.filter(inBranch),
    payrollHidden: source.payrollHidden,
  };
}
