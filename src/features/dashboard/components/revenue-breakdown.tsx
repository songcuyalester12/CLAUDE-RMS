import { Panel } from "@/components/shared/panel";
import { ALL_BRANCHES } from "@/config/business";
import { formatRange } from "@/lib/dates";
import { peso } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { DashboardData } from "../types";

function taxNote({ branches, branchId }: DashboardData): string {
  return branches
    .filter((branch) => branchId === ALL_BRANCHES || branch.id === branchId)
    .map(({ label, tax }) =>
      tax.registration === "vat" ? `${label}: ${tax.vatRatePct}% VAT` : `${label}: non-VAT`,
    )
    .join(". ");
}

export function RevenueBreakdown({ data }: { data: DashboardData }) {
  const { period, range } = data;
  const lines = [
    { label: "Gross sales", value: peso(period.grossSales) },
    { label: "Discounts", value: peso(-period.discounts) },
    { label: "Refunds", value: peso(-period.refunds) },
    { label: "Taxes", value: peso(-period.taxes) },
    { label: "Net revenue", value: peso(period.netRevenue), total: true },
  ];

  return (
    <Panel
      title="From gross sales to net revenue"
      description={`${formatRange(range.from, range.to)}. ${taxNote(data)}.`}
    >
      <dl className="grid divide-y @3xl:grid-cols-5 @3xl:divide-x @3xl:divide-y-0">
        {lines.map((line) => (
          <div
            key={line.label}
            className="flex items-baseline justify-between gap-3 py-2.5 @3xl:block @3xl:px-4 @3xl:py-0 @3xl:first:pl-0"
          >
            <dt className={cn("text-sm", line.total ? "font-semibold" : "text-muted-foreground")}>
              {line.label}
            </dt>
            <dd className="text-lg font-semibold tabular-nums">{line.value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
