import type { ReactNode } from "react";

import { formatRange } from "@/lib/dates";
import { percent, peso } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { DashboardData } from "../types";
import { ChangeNote } from "./change-note";

export function PeriodSummary({ data }: { data: DashboardData }) {
  const { period, range } = data;
  return (
    <section aria-labelledby="period-heading">
      <h2 id="period-heading" className="mb-3 font-semibold">
        Costs and profit, {formatRange(range.from, range.to)}
      </h2>
      <div className="grid gap-4 @3xl:grid-cols-3">
        <Figure label="Total expenses" value={peso(period.totalExpenses)}>
          <ChangeNote
            value={data.expensesChange}
            comparedWith="vs previous period"
            tone="lower-is-good"
          />
        </Figure>
        <FoodCost actual={period.foodCostPct} target={data.targetFoodCostPct} />
        <Figure
          label="Estimated operating profit"
          value={peso(period.operatingProfit)}
          negative={period.operatingProfit < 0}
        >
          <ChangeNote
            value={data.profitChange}
            comparedWith="vs previous period"
            tone="higher-is-good"
          />
        </Figure>
      </div>
    </section>
  );
}

function Figure({
  label,
  value,
  negative = false,
  children,
}: {
  label: string;
  value: string;
  negative?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1 rounded-lg border bg-card p-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={cn("text-2xl font-semibold tabular-nums", negative && "text-destructive")}>
        {value}
      </p>
      {children}
    </div>
  );
}

/** The bar runs from 0% to this value. */
const BAR_MAX = 50;

function FoodCost({ actual, target }: { actual: number | null; target: number }) {
  const over = actual !== null && actual > target;
  const difference = actual === null ? 0 : Math.abs(actual - target);
  return (
    <div className="rounded-lg border bg-card p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">Actual food cost</p>
          <p className="text-2xl font-semibold tabular-nums">
            {actual === null ? "No sales" : percent(actual)}
          </p>
        </div>
        <div className="space-y-1 text-right">
          <p className="text-sm text-muted-foreground">Target food cost</p>
          <p className="text-2xl font-semibold tabular-nums">{percent(target)}</p>
        </div>
      </div>
      <div className="relative my-2.5 h-2 rounded-full bg-muted" aria-hidden="true">
        <div
          className={cn("h-full rounded-full", over ? "bg-primary" : "bg-success")}
          style={{ width: `${Math.min(((actual ?? 0) / BAR_MAX) * 100, 100)}%` }}
        />
        <div
          className="absolute -inset-y-1 w-0.5 bg-foreground"
          style={{ left: `${(target / BAR_MAX) * 100}%` }}
        />
      </div>
      {actual !== null && (
        <p className={cn("text-sm font-medium", over ? "text-destructive" : "text-success")}>
          {over
            ? `${difference.toFixed(1)} points over target`
            : `${difference.toFixed(1)} points under target`}
        </p>
      )}
    </div>
  );
}
