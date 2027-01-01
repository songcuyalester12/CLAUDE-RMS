import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

import { Panel } from "@/components/shared/panel";
import { getModule, type ModuleId } from "@/config/modules";
import { formatRange } from "@/lib/dates";
import { count, peso } from "@/lib/format";
import type { DashboardData } from "../types";

function plural(value: number, one: string, many: string): string {
  return `${count(value)} ${value === 1 ? one : many}`;
}

export function LeakagePanel({ data }: { data: DashboardData }) {
  const { period, pendingPurchases, range } = data;
  const lost = period.cashShortage + period.inventoryDiscrepancyCost + period.wastageCost;

  const rows: { label: string; note: string; value: string; moduleId: ModuleId }[] = [
    {
      label: "Cash shortages",
      note: plural(period.cashShortageCount, "short closing", "short closings"),
      value: peso(period.cashShortage),
      moduleId: "cash-reconciliation",
    },
    {
      label: "Inventory discrepancies",
      note: plural(period.inventoryDiscrepancyItems, "item missing", "items missing"),
      value: peso(period.inventoryDiscrepancyCost),
      moduleId: "inventory",
    },
    {
      label: "Total wastage cost",
      note: "Spoiled, burnt or returned food",
      value: peso(period.wastageCost),
      moduleId: "wastage",
    },
    {
      label: "Cancelled and voided transactions",
      note: `${count(period.cancelledCount)} cancelled, ${count(period.voidedCount)} voided worth ${peso(period.voidedValue)}`,
      value: count(period.cancelledCount + period.voidedCount),
      moduleId: "audit-logs",
    },
    {
      label: "Pending purchase approvals",
      note: `Waiting now, worth ${peso(pendingPurchases.amount)}`,
      value: count(pendingPurchases.count),
      moduleId: "purchasing",
    },
  ];

  return (
    <Panel title="Possible leakages" description={formatRange(range.from, range.to)}>
      <div className="mb-2 rounded-md bg-accent px-4 py-3">
        <p className="text-2xl font-semibold tabular-nums">{peso(lost)}</p>
        <p className="text-sm">Cash shortages, missing stock and wastage combined</p>
      </div>
      <ul className="flex flex-1 flex-col divide-y">
        {rows.map((row) => (
          <li key={row.label} className="flex flex-1">
            <Link
              to={getModule(row.moduleId).to}
              className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-md px-1 py-3 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <span className="min-w-0">
                <span className="block font-medium">{row.label}</span>
                <span className="block text-sm text-muted-foreground">{row.note}</span>
              </span>
              <span className="text-lg font-semibold tabular-nums">{row.value}</span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
