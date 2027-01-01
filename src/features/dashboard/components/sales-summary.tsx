import type { ReactNode } from "react";

import { formatRange } from "@/lib/dates";
import { peso } from "@/lib/format";
import type { DashboardData } from "../types";
import { ChangeNote } from "./change-note";

/** Today and this month. These never follow the date filter. */
export function SalesSummary({ data }: { data: DashboardData }) {
  const { grossSales, netSales } = data.todayTotals;
  return (
    <section
      aria-label="Sales today and this month"
      className="grid divide-y divide-panel-border rounded-lg bg-panel text-panel-foreground @3xl:grid-cols-3 @3xl:divide-x @3xl:divide-y-0"
    >
      <Figure label="Today's gross sales" value={peso(grossSales)}>
        <ChangeNote value={data.todayChange} comparedWith="vs same day last week" tone="panel" />
      </Figure>
      <Figure label="Today's net sales" value={peso(netSales)}>
        <p className="text-sm text-panel-muted">
          After {peso(grossSales - netSales)} in discounts and refunds
        </p>
      </Figure>
      <Figure
        label={`Monthly sales, ${formatRange(data.monthFrom, data.today)}`}
        value={peso(data.monthSales)}
      >
        <ChangeNote value={data.monthChange} comparedWith="vs same days last month" tone="panel" />
      </Figure>
    </section>
  );
}

function Figure({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <div className="space-y-1 p-5">
      <p className="text-sm text-panel-muted">{label}</p>
      <p className="text-3xl font-semibold tabular-nums">{value}</p>
      {children}
    </div>
  );
}
