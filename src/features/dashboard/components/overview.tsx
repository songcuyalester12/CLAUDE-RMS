/** The top of the dashboard: today at a glance. */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis } from "recharts";

import { FormDialog } from "@/components/shared/form-dialog";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { ChartContainer } from "@/components/ui/chart";
import { ALL_BRANCHES } from "@/config/business";
import { PrintButtons } from "@/features/pos/print-buttons";
import { orderPlace, orderQuery } from "@/features/pos/pos-service";
import { formatDateTime } from "@/lib/dates";
import { count, peso, pesoExact, pesoShort } from "@/lib/format";
import { cn } from "@/lib/utils";
import { itemsSoldQuery, totalsOf } from "../items-sold";
import { hourPoints, pockets, todayQuery } from "../today";
import type { DashboardData } from "../types";
import { ChartTooltipBox } from "./chart-tooltip";

const ranges = ["Daily", "Weekly", "Monthly"] as const;

const sum = (rows: readonly { orders: number; sales: number }[]) => ({
  orders: rows.reduce((total, row) => total + row.orders, 0),
  sales: rows.reduce((total, row) => total + row.sales, 0),
});

function Change({ now, before }: { now: number; before: number }) {
  if (before <= 0)
    return <p className="text-xs text-muted-foreground">No sales this day last week</p>;
  const percent = ((now - before) / before) * 100;
  return (
    <p className={cn("text-xs", percent < 0 ? "text-destructive" : "text-success")}>
      {percent >= 0 ? "+" : ""}
      {percent.toFixed(1)}% vs last week
    </p>
  );
}

function Tile({
  title,
  value,
  children,
}: {
  title: string;
  value: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border bg-card p-4 shadow-xs">
      <h2 className="text-sm">{title}</h2>
      <p className="my-1 text-2xl font-bold break-words tabular-nums">{value}</p>
      {children}
    </section>
  );
}

const statusStyle = {
  paid: ["Paid", "bg-brand-soft text-brand"],
  open: ["Open", "bg-muted text-foreground"],
  waiting: ["Waiting", "bg-accent text-warning"],
  cancelled: ["Cancelled", "bg-destructive/10 text-destructive"],
} as const;

const methodLabel: Record<string, string> = {
  cash: "Cash",
  gcash: "GCash",
  maya: "Maya",
  qrph: "QR Ph",
  card: "Card",
  mixed: "Mixed",
};

export function Overview({ data }: { data: DashboardData }) {
  const live = useQuery(todayQuery());
  const sold = useQuery(itemsSoldQuery(data.today, data.today));
  const [range, setRange] = useState<(typeof ranges)[number]>("Daily");

  const shown = <T extends { branchId: string }>(rows: readonly T[] | undefined) =>
    (rows ?? []).filter((row) => data.branchId === ALL_BRANCHES || row.branchId === data.branchId);
  const today = sum(shown(live.data?.today));
  const before = sum(shown(live.data?.lastWeek));
  const average = today.orders ? today.sales / today.orders : 0;
  const totals = totalsOf(shown(sold.data));
  const category = [...totals.categories].sort((a, b) => b.sales - a.sales)[0];
  const top = [...totals.items].sort((a, b) => b.quantity - a.quantity).slice(0, 3);
  const recent = shown(live.data?.recent);
  const open = shown(live.data?.openShifts).length > 0;

  const points =
    range === "Daily"
      ? hourPoints(shown(live.data?.hours))
      : (range === "Weekly" ? data.week : data.months).map((point) => ({
          label: point.label,
          sales: point.grossSales,
        }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">{formatDateTime(new Date().toISOString())}</p>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {live.data && (
            <p>
              Register:{" "}
              <span
                className={cn(
                  "rounded-full px-3 py-1 font-semibold",
                  open ? "bg-brand-soft text-brand" : "bg-muted text-muted-foreground",
                )}
              >
                {open ? "Open" : "Closed"}
              </span>
            </p>
          )}
          <Button asChild className="h-11">
            <Link to="/point-of-sale">
              <Plus aria-hidden="true" /> New order
            </Link>
          </Button>
        </div>
      </div>

      {live.error && <p className="text-sm text-destructive">{live.error.message}</p>}
      <div className="grid gap-4 @md:grid-cols-2 @5xl:grid-cols-4">
        <Tile title="Today's sales" value={pesoExact(today.sales)}>
          <Change now={today.sales} before={before.sales} />
        </Tile>
        <Tile title="Orders today" value={count(today.orders)}>
          <Change now={today.orders} before={before.orders} />
        </Tile>
        <Tile title="Average order" value={pesoExact(average)}>
          <Change now={average} before={before.orders ? before.sales / before.orders : 0} />
        </Tile>
        <Tile title="Top category" value={category?.name ?? "None yet"}>
          <p className="text-xs text-muted-foreground">{pesoExact(category?.sales ?? 0)}</p>
        </Tile>
      </div>

      {live.data?.methods && (
        <div className="grid gap-4 @md:grid-cols-3">
          {pockets.map((pocket) => {
            const paid = (period: "today" | "month") =>
              shown(live.data?.methods)
                .filter(
                  (row) =>
                    row.period === period &&
                    (pocket.methods as readonly string[]).includes(row.method),
                )
                .reduce((total, row) => total + row.amount, 0);
            return (
              <Tile
                key={pocket.title}
                title={`${pocket.title} today`}
                value={pesoExact(paid("today"))}
              >
                <p className="text-sm tabular-nums">This month: {pesoExact(paid("month"))}</p>
                <p className="text-xs text-muted-foreground">{pocket.note}</p>
              </Tile>
            );
          })}
        </div>
      )}

      <div className="grid gap-4 @4xl:grid-cols-[2fr_1fr]">
        <Panel title="Sales and growth trend">
          <div className="mb-3 flex gap-1" role="group" aria-label="Period">
            {ranges.map((name) => (
              <Button
                key={name}
                variant={range === name ? "default" : "outline"}
                className="h-11"
                aria-pressed={range === name}
                onClick={() => setRange(name)}
              >
                {name}
              </Button>
            ))}
          </div>
          {points.length === 0 ? (
            <p className="text-muted-foreground">No sales yet today.</p>
          ) : (
            <ChartContainer
              config={{}}
              className="aspect-auto h-64 w-full"
              role="img"
              aria-label={`${range} sales chart`}
            >
              <ComposedChart data={points}>
                <CartesianGrid vertical={false} strokeDasharray="4 4" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={12} />
                <YAxis tickFormatter={pesoShort} tickLine={false} axisLine={false} width={48} />
                <Tooltip
                  isAnimationActive={false}
                  content={({ payload }) => {
                    const point = payload?.[0]?.payload as (typeof points)[number] | undefined;
                    return point ? (
                      <ChartTooltipBox
                        title={point.label}
                        rows={[{ label: "Sales", value: peso(point.sales) }]}
                      />
                    ) : null;
                  }}
                />
                <Bar
                  dataKey="sales"
                  fill="var(--brand)"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={40}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="sales"
                  type="monotone"
                  stroke="var(--pos-action)"
                  strokeWidth={3}
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ChartContainer>
          )}
        </Panel>

        <Panel title="Business insights">
          {data.alerts.length > 0 && (
            <ul className="mb-4 space-y-1 rounded-lg bg-accent p-3 text-sm">
              {data.alerts.slice(0, 3).map((alert) => (
                <li key={alert.id}>{alert.detail}</li>
              ))}
            </ul>
          )}
          <h3 className="text-sm font-semibold">Top selling today</h3>
          {top.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing sold yet.</p>
          ) : (
            <ol className="mt-2 space-y-3">
              {top.map((item, index) => (
                <li key={item.name} className="text-sm">
                  <span className="font-medium">{item.name}</span>
                  <span className="block text-muted-foreground">
                    {pesoExact(item.sales)}, {count(item.quantity)} sold
                  </span>
                  <span className="mt-1 block h-2 rounded-full bg-muted" aria-hidden="true">
                    <span
                      className={cn(
                        "block h-2 rounded-full",
                        index === 0 ? "bg-brand" : "bg-pos-action",
                      )}
                      style={{ width: `${(item.quantity / top[0]!.quantity) * 100}%` }}
                    />
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>

      <Panel title="Recent orders">
        {recent.length === 0 ? (
          <p className="text-muted-foreground">{live.data ? "No orders yet." : "Loading…"}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[42rem] text-sm">
              <thead className="bg-muted text-left">
                <tr>
                  {["Order", "Time", "Table", "Payment", "Items", "Total", "Status", "Actions"].map(
                    (name) => (
                      <th key={name} className="p-2 font-semibold">
                        {name}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {recent.map((order) => {
                  const [label, style] = statusStyle[order.status];
                  return (
                    <tr key={order.id} className="border-t">
                      <td className="p-2">{order.reference}</td>
                      <td className="p-2">{formatDateTime(order.at)}</td>
                      <td className="p-2">{orderPlace(order)}</td>
                      <td className="p-2">
                        {order.method ? (methodLabel[order.method] ?? order.method) : "—"}
                      </td>
                      <td className="p-2">{count(order.count)}</td>
                      <td className="p-2 tabular-nums">{pesoExact(order.total)}</td>
                      <td className="p-2">
                        <span className={cn("rounded-full px-3 py-1", style)}>{label}</span>
                      </td>
                      <td className="p-2">
                        <FormDialog
                          title={order.reference}
                          description={orderPlace(order)}
                          trigger={
                            <Button variant="outline" className="h-9 bg-card">
                              View / Print
                            </Button>
                          }
                        >
                          {() => <OrderView id={order.id} />}
                        </FormDialog>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

function OrderView({ id }: { id: string }) {
  const order = useQuery(orderQuery(id));
  if (!order.data) {
    return <p className="text-muted-foreground">{order.error?.message ?? "Loading…"}</p>;
  }
  return (
    <div className="space-y-3">
      <ul className="divide-y text-sm">
        {order.data.lines.map((line) => (
          <li key={line.id} className="flex justify-between gap-3 py-2">
            <span className={cn(line.cancelled && "line-through opacity-60")}>{line.name}</span>
            <span className="tabular-nums">{pesoExact(line.amount ?? line.price)}</span>
          </li>
        ))}
      </ul>
      {order.data.total !== null && (
        <p className="flex justify-between border-t pt-2 font-semibold">
          <span>Total</span>
          <span>{pesoExact(order.data.total)}</span>
        </p>
      )}
      <PrintButtons order={order.data} unsaved={false} save={async () => {}} canPrice={false} />
    </div>
  );
}
