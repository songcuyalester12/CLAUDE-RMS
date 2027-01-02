/** Units and sales by category and item, for one day or one month, per cashier. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { ALL_BRANCHES } from "@/config/business";
import { useAccess } from "@/features/access/access-context";
import { BrowserSlip, printBrowserSlip } from "@/features/printing/browser-slip";
import { print, usePrinter } from "@/features/printing/printer";
import { addDays, formatLongDay, formatMonth, shiftMonth, startOfMonth } from "@/lib/dates";
import { count, pesoExact } from "@/lib/format";
import { itemsSoldQuery, soldSlip, totalsOf, type Line } from "../items-sold";
import type { DashboardData } from "../types";

type Period = "day" | "month";

export function ItemsSold({ data }: { data: DashboardData }) {
  const { access } = useAccess();
  const { connected } = usePrinter();
  const [period, setPeriod] = useState<Period>("day");
  const [day, setDay] = useState(data.today);
  const [cashier, setCashier] = useState("");

  const chosen = day || data.today;
  const from = period === "day" ? chosen : startOfMonth(chosen);
  const monthEnd = addDays(shiftMonth(chosen, 1), -1);
  const to = period === "day" ? chosen : monthEnd;
  const label = period === "day" ? formatLongDay(chosen) : formatMonth(chosen);

  const sold = useQuery(itemsSoldQuery(from, to));
  const inBranch = (sold.data ?? []).filter(
    (row) => data.branchId === ALL_BRANCHES || row.branchId === data.branchId,
  );
  const cashiers = [
    ...new Map(inBranch.map((row) => [row.cashierId ?? "", row.cashier])).entries(),
  ];
  // A cashier who sold nothing in the new period falls back to everyone.
  const picked = cashiers.find(([id]) => id === cashier);
  const totals = totalsOf(
    picked ? inBranch.filter((row) => (row.cashierId ?? "") === picked[0]) : inBranch,
  );
  const slip = soldSlip({
    restaurant: access.branches[0]?.restaurantName ?? "",
    period: label,
    cashier: picked?.[1] ?? "All",
    totals,
  });

  const choice = (active: boolean, text: string, onClick: () => void, key?: string) => (
    <Button
      key={key}
      type="button"
      variant={active ? "default" : "outline"}
      className="h-11"
      aria-pressed={active}
      onClick={onClick}
    >
      {text}
    </Button>
  );

  const table = (title: string, lines: Line[]) => (
    <table className="w-full text-sm tabular-nums">
      <thead>
        <tr className="border-b text-left">
          <th className="py-2 font-semibold">{title}</th>
          <th className="w-16 py-2 text-right font-semibold">Units</th>
          <th className="w-32 py-2 text-right font-semibold">Sales</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={line.name} className="border-b last:border-0">
            <td className="py-2 pr-2">{line.name}</td>
            <td className="py-2 text-right">{count(line.quantity)}</td>
            <td className="py-2 text-right">{pesoExact(line.sales)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <Panel title="Items sold" description={`${label}. Service charge is not included.`}>
      <div className="flex flex-wrap items-end gap-2">
        {choice(period === "day", "Daily", () => setPeriod("day"))}
        {choice(period === "month", "Monthly", () => setPeriod("month"))}
        <FormField
          label={period === "day" ? "Day" : "Any day in the month"}
          type="date"
          max={data.today}
          value={day}
          onChange={(event) => setDay(event.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          className="h-11 bg-card"
          disabled={totals.quantity === 0}
          onClick={() => {
            if (!connected) return printBrowserSlip();
            void print(slip).catch((error: Error) => toast.error(error.message));
          }}
        >
          Print
        </Button>
      </div>

      {!sold.data ? (
        <p className="mt-4 text-muted-foreground">{sold.error?.message ?? "Loading…"}</p>
      ) : totals.quantity === 0 ? (
        <p className="mt-4 text-muted-foreground">Nothing was sold.</p>
      ) : (
        <>
          {cashiers.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Cashier">
              {choice(!picked, "All", () => setCashier(""), "all")}
              {cashiers.map(([id, name]) =>
                choice(picked?.[0] === id, name, () => setCashier(id), id),
              )}
            </div>
          )}
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-lg border p-3">
              <dt className="text-sm text-muted-foreground">Total units sold</dt>
              <dd className="text-2xl font-semibold tabular-nums">{count(totals.quantity)}</dd>
            </div>
            <div className="rounded-lg border p-3">
              <dt className="text-sm text-muted-foreground">Total sales</dt>
              <dd className="text-2xl font-semibold tabular-nums">{pesoExact(totals.sales)}</dd>
            </div>
          </dl>
          <div className="mt-4 grid items-start gap-6 @4xl:grid-cols-2">
            {table("Category", totals.categories)}
            {table("Item", totals.items)}
          </div>
          <BrowserSlip rows={slip} />
        </>
      )}
    </Panel>
  );
}
