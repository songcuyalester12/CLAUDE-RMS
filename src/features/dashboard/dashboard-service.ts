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
import { resolveRange, type DashboardSearch } from "@/lib/date-range";
import { demoAlerts, demoPurchaseRequests, demoRecords, demoTopItems } from "./demo-data";
import { between, change, summarize, trendPoints } from "./metrics";
import type { DashboardBranch, DashboardData, MonthPoint } from "./types";

const MONTHS_SHOWN = 12;
const MIN_TREND_DAYS = 7;
const MAX_DAILY_POINTS = 45;

/**
 * Everything the dashboard shows, in one call. This is the seam for the database:
 * swap the demo reads below for queries and keep the returned shape.
 */
export function getDashboardData(
  search: DashboardSearch,
  accessBranches: AccessBranch[],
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

  const earliestDay = shiftMonth(today, -MONTHS_SHOWN);
  const range = resolveRange(search, today, earliestDay);
  const records = demoRecords(shown, earliestDay, today);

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

  const pending = demoPurchaseRequests.filter(inBranch);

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
      count: pending.length,
      amount: pending.reduce((total, request) => total + request.amount, 0),
    },
    trend: trendPoints(
      records,
      trendFrom < earliestDay ? earliestDay : trendFrom,
      range.to,
      weekly ? 7 : 1,
    ),
    trendUnit: weekly ? "week" : "day",
    trendRange: { from: trendFrom < earliestDay ? earliestDay : trendFrom, to: range.to },
    months,
    topItems: demoTopItems(between(records, range.from, range.to)),
    alerts: demoAlerts(records, shown, today).filter(inBranch),
  };
}
