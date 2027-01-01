import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, type LinkProps } from "@tanstack/react-router";
import { BadgeCheck, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { FilterSelect } from "@/components/shared/filter-select";
import { PageIntro } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { RecordStatus } from "@/components/shared/record-status";
import { useBranches } from "@/features/inventory/use-branches";
import { deliveryLook } from "@/features/receiving/statuses";
import { formatDateTime, formatRange, manilaToday, startOfMonth } from "@/lib/dates";
import { count, percent, peso, pesoExact, unitCost } from "@/lib/format";
import { percentChange } from "./amounts";
import { overviewQuery } from "./purchasing-service";
import { issueText } from "./statuses";

export function OverviewPage({
  branch,
  onBranchChange,
}: {
  branch: string | undefined;
  onBranchChange: (branch: string | undefined) => void;
}) {
  const { options: branches } = useBranches();
  const { data } = useSuspenseQuery(overviewQuery(branch ?? null));
  const today = manilaToday();
  const highest = data.topSuppliers[0]?.total ?? 0;

  return (
    <div className="@container space-y-5">
      <PageIntro title="Purchasing overview">
        {branches.length > 1 && (
          <FilterSelect
            label="Branch"
            value={branch ?? "all"}
            onChange={(next) => onBranchChange(next === "all" ? undefined : next)}
            options={[{ value: "all", label: "All branches" }, ...branches]}
          />
        )}
      </PageIntro>
      <p className="flex items-start gap-2.5 rounded-lg border border-success bg-card px-4 py-3 text-sm">
        <BadgeCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
        <span>
          <strong className="font-semibold">Actual records.</strong> These figures come from your
          recorded deliveries, orders and payments, not from sample data.
        </span>
      </p>

      <section
        aria-label="Purchases and supplier balances"
        className="grid divide-y divide-panel-border rounded-lg bg-panel text-panel-foreground @2xl:grid-cols-2 @2xl:divide-y-0 @5xl:grid-cols-4 @5xl:divide-x"
      >
        <Figure label="Purchases today" value={peso(data.today)} note="Accepted deliveries" />
        <Figure
          label="Purchases this month"
          value={peso(data.month)}
          note={formatRange(startOfMonth(today), today)}
        />
        <Figure label="Owed to suppliers" value={peso(data.owed)} note="All unpaid bills" />
        <Figure
          label="Overdue payments"
          value={peso(data.overdue)}
          note={`${count(data.overdueBills)} ${data.overdueBills === 1 ? "bill" : "bills"} past due`}
        />
      </section>

      <div className="grid gap-5 @4xl:grid-cols-2">
        <Panel title="Needs attention">
          <ul className="divide-y">
            <Attention
              to="/purchasing/approvals"
              label="Waiting for approval"
              note="Requests, orders, deliveries and payments"
              value={data.pendingApprovals}
            />
            <Attention
              to="/purchasing/orders"
              label="Orders not fully delivered"
              note={`${count(data.lateOrders)} late`}
              value={data.openOrders}
            />
            <Attention
              to="/suppliers/bills"
              label="Overdue bills"
              note={pesoExact(data.overdue)}
              value={data.overdueBills}
            />
          </ul>
        </Panel>
        <Panel title="Top suppliers" description="By accepted deliveries in the last 90 days">
          {data.topSuppliers.length === 0 ? (
            <Nothing>No deliveries yet.</Nothing>
          ) : (
            <ol className="space-y-4">
              {data.topSuppliers.map((item) => (
                <li key={item.id}>
                  <div className="flex justify-between gap-4">
                    <Link
                      to="/suppliers/$supplierId"
                      params={{ supplierId: item.id }}
                      className="min-w-0 truncate font-medium underline-offset-4 hover:underline"
                    >
                      {item.name}
                    </Link>
                    <span className="tabular-nums">{peso(item.total)}</span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-muted" aria-hidden="true">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${(item.total / highest) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Panel>
        <Panel title="Price increases" description="Above your price alert, in the last 30 days">
          {data.priceIncreases.length === 0 ? (
            <Nothing>No unusual price in the last 30 days.</Nothing>
          ) : (
            <ul className="divide-y">
              {data.priceIncreases.map((item) => (
                <li key={`${item.receiptId}-${item.ingredient}`}>
                  <Link
                    to="/stock-receiving/deliveries/$deliveryId"
                    params={{ deliveryId: item.receiptId }}
                    className="flex items-center justify-between gap-4 rounded-md py-3 hover:bg-muted"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">
                        {item.ingredient}, {item.supplier}
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        {unitCost(item.price, item.unit)}, usually {unitCost(item.usual, item.unit)}
                      </span>
                    </span>
                    <strong className="shrink-0 font-semibold text-destructive tabular-nums">
                      +{percent(percentChange(item.usual, item.price))}
                    </strong>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Delivery discrepancies" description="In the last 30 days">
          {data.discrepancies.length === 0 ? (
            <Nothing>Every delivery matched its order.</Nothing>
          ) : (
            <ul className="divide-y">
              {data.discrepancies.map((item) => (
                <li key={item.id}>
                  <Link
                    to="/stock-receiving/deliveries/$deliveryId"
                    params={{ deliveryId: item.id }}
                    className="block space-y-1 rounded-md py-3 hover:bg-muted"
                  >
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {item.supplier}, {item.reference}
                      </span>
                      <RecordStatus {...deliveryLook(item.status)} />
                    </span>
                    {item.issues.map((issue) => (
                      <span key={`${issue.code}-${issue.item ?? ""}`} className="block text-sm">
                        {issueText(issue)}
                      </span>
                    ))}
                    <span className="block text-sm text-muted-foreground">
                      {formatDateTime(item.at)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="space-y-1 p-5">
      <p className="text-sm text-panel-muted">{label}</p>
      <p className="text-3xl font-semibold tabular-nums">{value}</p>
      <p className="text-sm text-panel-muted">{note}</p>
    </div>
  );
}

function Attention({
  to,
  label,
  note,
  value,
}: {
  to: NonNullable<LinkProps["to"]>;
  label: string;
  note: string;
  value: number;
}) {
  return (
    <li>
      <Link
        to={to}
        className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-md px-1 py-3 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
      >
        <span className="min-w-0">
          <span className="block font-medium">{label}</span>
          <span className="block text-sm text-muted-foreground">{note}</span>
        </span>
        <span className="text-lg font-semibold tabular-nums">{count(value)}</span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
      </Link>
    </li>
  );
}

function Nothing({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground">{children}</p>;
}
