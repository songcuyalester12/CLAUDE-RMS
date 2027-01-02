import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { DateRangeFilter } from "@/components/shared/date-range-filter";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { downloadCsv } from "@/features/pos/csv";
import { resolveRange, type DashboardSearch } from "@/lib/date-range";
import { addDays, formatRange, manilaToday } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { average, moneyLines, salesCsv, salesQuery, type SalesReport } from "./report-service";
import { usePayWays } from "@/features/pos/pay-ways";

export function ReportsPage() {
  const { access, can } = useAccess();
  const branches = access.branches.filter((branch) => branch.isActive);
  const [branch, setBranch] = useState("");
  const branchId = branch || branches[0]?.id || "";
  // So added ways of paying show under the owner's names.
  usePayWays(branchId);
  const today = manilaToday();
  // The database gives at most a year and a day at a time.
  const earliest = addDays(today, -366);
  const [search, setSearch] = useState<DashboardSearch>({ range: "today" });
  const range = resolveRange(search, today, earliest);
  const allowed = can("pos.manage");
  const report = useQuery({
    ...salesQuery(branchId, range.from, range.to),
    enabled: allowed && branchId !== "",
  });

  if (!allowed) {
    return <EmptyNote>Only the owner or a manager can see sales reports.</EmptyNote>;
  }
  const data = report.data;
  return (
    <div className="max-w-5xl space-y-5">
      <PageIntro title="Reports" description={`Sales, ${formatRange(range.from, range.to)}`}>
        {data && (
          <Button
            variant="outline"
            className="h-11 bg-card"
            onClick={() =>
              downloadCsv(
                `rrms-sales-${range.from}-to-${range.to}.csv`,
                salesCsv(data, range.from, range.to),
              )
            }
          >
            Download for Excel
          </Button>
        )}
      </PageIntro>
      <div className="flex flex-wrap items-end gap-3">
        <DateRangeFilter range={range} today={today} earliestDay={earliest} onChange={setSearch} />
        {branches.length > 1 && (
          <SelectField
            label="Branch"
            value={branchId}
            onChange={setBranch}
            options={branches.map((entry) => ({
              value: entry.id,
              label: `${entry.restaurantName}, ${entry.name}`,
            }))}
          />
        )}
      </div>
      {!data ? (
        <EmptyNote>{report.error?.message ?? "Loading…"}</EmptyNote>
      ) : (
        <Sales report={data} />
      )}
    </div>
  );
}

function Sales({ report }: { report: SalesReport }) {
  const figures = [
    ["Total sales", pesoExact(report.sales)],
    ["Paid orders", String(report.orders)],
    ["Average per order", pesoExact(average(report))],
    ["Cancellations", String(report.cancelled)],
  ];
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {figures.map(([label, value]) => (
          <div key={label} className="rounded-lg border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold break-words">{value}</dd>
          </div>
        ))}
      </dl>

      {report.days.length > 1 && (
        <Panel title="Sales per day">
          <div className="h-64" role="img" aria-label="Bar chart of sales per day">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report.days}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(day: string) => day.slice(5)}
                  tickLine={false}
                  fontSize={12}
                />
                <YAxis width={70} tickLine={false} axisLine={false} fontSize={12} />
                <Tooltip formatter={(value: number) => [pesoExact(value), "Sales"]} />
                <Bar dataKey="sales" fill="var(--primary)" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      )}

      <Panel title="Money">
        <Table
          head={["", "Amount"]}
          rows={moneyLines(report).map(([label, value]) => [label, pesoExact(value)])}
        />
      </Panel>

      <Panel title="Best sellers">
        {report.items.length === 0 ? (
          <p className="text-muted-foreground">Nothing sold in this period.</p>
        ) : (
          <Table
            head={["Item", "Sold", "Amount"]}
            rows={report.items
              .slice(0, 20)
              .map((item) => [item.name, String(item.quantity), pesoExact(item.amount)])}
          />
        )}
      </Panel>

      <Panel title="Sales per cashier">
        {report.cashiers.length === 0 ? (
          <p className="text-muted-foreground">No sales in this period.</p>
        ) : (
          <Table
            head={["Cashier", "Orders", "Sales"]}
            rows={report.cashiers.map((row) => [
              row.name ?? "Unknown",
              String(row.orders),
              pesoExact(row.sales),
            ])}
          />
        )}
      </Panel>
    </>
  );
}

/** The first column is words; the rest are numbers, lined up on the right. */
function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b text-sm text-muted-foreground">
            {head.map((label, i) => (
              <th key={i} className={`py-2 font-medium ${i > 0 ? "pl-3 text-right" : ""}`}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, row) => (
            <tr key={row} className="border-b last:border-0">
              {cells.map((cell, i) => (
                <td key={i} className={`py-2 ${i > 0 ? "pl-3 text-right tabular-nums" : ""}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
