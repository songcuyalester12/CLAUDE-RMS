import { useState } from "react";

import { Button } from "@/components/ui/button";
import { formatLongDay } from "@/lib/dates";
import { AlertsPanel } from "./components/alerts-panel";
import { BestSellers } from "./components/best-sellers";
import { DailySalesChart, MonthlySalesChart } from "./components/sales-charts";
import { DashboardFilters } from "./components/dashboard-filters";
import { ExpenseBreakdown } from "./components/expense-breakdown";
import { ItemsSold } from "./components/items-sold";
import { FoodCostChart } from "./components/food-cost-chart";
import { Overview } from "./components/overview";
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
  const [more, setMore] = useState(false);
  return (
    <div className="@container space-y-5">
      <div className="border-b pb-3">
        <h1 className="text-xl font-bold">Dashboard / Business Overview</h1>
        <p className="text-sm text-muted-foreground">Smooth flow, growing business</p>
      </div>
      <Overview data={data} />

      <Button
        variant="outline"
        className="h-11 w-full bg-card font-semibold text-brand"
        aria-expanded={more}
        onClick={() => setMore(!more)}
      >
        {more ? "Hide more figures" : "More figures (expenses, profit, items sold, alerts)"}
      </Button>
      {more && (
        <>
          <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
            <p className="text-muted-foreground">{formatLongDay(data.today)}, Manila time</p>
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
        </>
      )}
    </div>
  );
}
