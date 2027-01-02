import { formatLongDay } from "@/lib/dates";
import { AlertsPanel } from "./components/alerts-panel";
import { BestSellers } from "./components/best-sellers";
import { DailySalesChart, MonthlySalesChart } from "./components/sales-charts";
import { DashboardFilters } from "./components/dashboard-filters";
import { ExpenseBreakdown } from "./components/expense-breakdown";
import { ItemsSold } from "./components/items-sold";
import { FoodCostChart } from "./components/food-cost-chart";
import { LeakagePanel } from "./components/leakage-panel";
import { PeriodSummary } from "./components/period-summary";
import { RevenueBreakdown } from "./components/revenue-breakdown";
import { SalesSummary } from "./components/sales-summary";
import type { DashboardSearch } from "@/lib/date-range";
import type { DashboardData } from "./types";

interface DashboardPageProps {
  data: DashboardData;
  onSearchChange: (search: DashboardSearch) => void;
}

export function DashboardPage({ data, onSearchChange }: DashboardPageProps) {
  return (
    <div className="@container space-y-5">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Owner dashboard</h1>
          <p className="mt-1 text-muted-foreground">{formatLongDay(data.today)}, Manila time</p>
        </div>
        <DashboardFilters data={data} onSearchChange={onSearchChange} />
      </div>

      {data.payrollHidden && (
        <p className="rounded-lg border bg-accent px-4 py-3 text-sm">
          Staff pay is only shown to the owner, so expenses and profit here do not include it.
        </p>
      )}
      <SalesSummary data={data} />
      <ItemsSold data={data} />
      <PeriodSummary data={data} />
      <RevenueBreakdown data={data} />

      <div className="grid gap-5 @4xl:grid-cols-2">
        <LeakagePanel data={data} />
        <AlertsPanel data={data} />
      </div>

      <DailySalesChart data={data} />
      <div className="grid gap-5 @4xl:grid-cols-2">
        <MonthlySalesChart data={data} />
        <FoodCostChart data={data} />
        <ExpenseBreakdown data={data} />
        <BestSellers data={data} />
      </div>
    </div>
  );
}
