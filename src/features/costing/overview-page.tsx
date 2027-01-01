import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { BadgeCheck } from "lucide-react";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { PortionAlerts } from "@/features/recipes/portion-alerts";
import { yieldPct } from "@/features/recipes/statuses";
import type { ResolvedRange } from "@/lib/date-range";
import { formatDateTime, formatRange } from "@/lib/dates";
import { exactQuantity, percent, pesoExact, unitCost } from "@/lib/format";
import { CostFilters, type CostSearch } from "./cost-filters";
import { costEventsQuery } from "./costing-service";
import { costMatches } from "./item-costs-page";
import { useMenuCosts, type CostRow } from "./use-menu-costs";

export function FoodCostOverview({
  search,
  range,
  onSearchChange,
}: {
  search: CostSearch;
  range: ResolvedRange;
  onSearchChange: (search: CostSearch) => void;
}) {
  const { can, access } = useAccess();
  const { options, labelOf } = useBranches();
  const costs = useMenuCosts();
  const { data: events } = useSuspenseQuery(
    costEventsQuery(search.branch ?? null, range.from, range.to),
  );
  if (!can("costing.view")) return <EmptyNote>Your role cannot see food costs.</EmptyNote>;
  const rows = costs.filter((row) => costMatches(row, search));
  const complete = rows.filter((row) => row.foodPct !== null);
  const above = complete.filter((row) => row.overTarget).length;
  const missing = rows.filter((row) => row.problem).length;
  const highest = [...complete].sort((a, b) => (b.foodPct ?? 0) - (a.foodPct ?? 0)).slice(0, 8);
  const best = rows
    .filter((row) => row.contribution !== null)
    .sort((a, b) => (b.contribution ?? 0) - (a.contribution ?? 0))
    .slice(0, 5);
  const places = new Set(
    access.branches
      .filter((branch) => !search.restaurant || branch.restaurantId === search.restaurant)
      .map((branch) => branch.id),
  );
  const itemIds = new Set(rows.map((row) => row.itemId));
  const rises = events.priceIncreases
    .filter((event) => places.has(event.branchId))
    .map((event) => ({
      ...event,
      affected: event.affected.filter((item) => itemIds.has(item.itemId)),
    }))
    .filter((event) => !search.category || event.affected.length > 0);
  const portions = events.portions.filter(
    (event) => places.has(event.branchId) && itemIds.has(event.itemId),
  );
  const batches = events.batches.filter((event) => places.has(event.branchId));
  const categories = [...new Set(costs.map((row) => row.item.category))].sort();

  return (
    <div className="@container space-y-5">
      <PageIntro
        title="Food cost overview"
        description="Find dishes that cost too much, and what is pushing the cost up."
      />
      <CostFilters
        search={search}
        onSearchChange={onSearchChange}
        categories={categories}
        range={range}
      />
      <p className="flex items-start gap-2.5 rounded-lg border border-success bg-card px-4 py-3 text-sm">
        <BadgeCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
        <span>
          <strong>Actual recipes and records.</strong> Costs use today's ingredient costs and
          approved recipes, not invented sales. Price, yield and portion changes below cover{" "}
          {formatRange(range.from, range.to)}.
        </span>
      </p>
      <section
        aria-label="Food cost summary"
        className="grid divide-y divide-panel-border rounded-lg bg-panel text-panel-foreground @2xl:grid-cols-2 @2xl:divide-y-0 @5xl:grid-cols-4 @5xl:divide-x"
      >
        <Figure
          label="Menu items costed"
          value={String(new Set(complete.map((row) => row.itemId)).size)}
          note="Approved recipes and prices"
        />
        <Figure label="Above target food cost" value={String(above)} note="Sizes and branches" />
        <Figure
          label="Cost not yet complete"
          value={String(missing)}
          note="Missing recipe, cost or price"
        />
        <Figure
          label="Portions outside the limit"
          value={String(portions.reduce((sum, entry) => sum + entry.outside, 0))}
          note="In the selected period"
        />
      </section>
      <PortionAlerts alerts={events.alerts.filter((alert) => places.has(alert.branchId))} />
      <div className="grid gap-5 @4xl:grid-cols-2">
        <Panel
          title="Highest food costs"
          description="Today's cost as a share of the price without VAT"
          action={
            <Link
              to="/food-costing/items"
              className="text-sm font-medium underline underline-offset-4"
            >
              All costs
            </Link>
          }
        >
          <Ranked rows={highest} labelOf={options.length > 1 ? labelOf : undefined} kind="cost" />
        </Panel>
        <Panel
          title="Most left after direct costs"
          description="Per item, before wages, rent and other expenses"
        >
          <Ranked rows={best} labelOf={options.length > 1 ? labelOf : undefined} kind="profit" />
        </Panel>
        <Panel
          title="Ingredient price increases"
          description="From recorded deliveries in the selected period"
        >
          {rises.length === 0 ? (
            <Nothing>No recorded price increase in this period.</Nothing>
          ) : (
            <ul className="divide-y">
              {rises.map((rise) => (
                <li
                  key={`${rise.receiptId}-${rise.ingredient}`}
                  className="space-y-2 py-3 first:pt-0 last:pb-0"
                >
                  <Link
                    to="/stock-receiving/deliveries/$deliveryId"
                    params={{ deliveryId: rise.receiptId }}
                    className="flex items-start justify-between gap-4 rounded-md hover:bg-muted"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">{rise.ingredient}</span>
                      <span className="block text-sm text-muted-foreground">
                        {unitCost(rise.price, rise.unit)}, was {unitCost(rise.previous, rise.unit)}
                      </span>
                    </span>
                    <strong className="shrink-0 text-destructive tabular-nums">
                      +{percent((rise.price / rise.previous - 1) * 100)}
                    </strong>
                  </Link>
                  {rise.affected.length > 0 && (
                    <p className="text-sm">
                      Recipes affected:{" "}
                      {rise.affected
                        .map((item) => `${item.name}, +${pesoExact(item.effect)} per serving`)
                        .join("; ")}
                      .
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(rise.at)}
                    {options.length > 1 && `. ${labelOf(rise.branchId)}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel
          title="Batch yield differences"
          description="Finished quantity far from the recipe; all prepared items"
        >
          {batches.length === 0 ? (
            <Nothing>No yield discrepancy in this period.</Nothing>
          ) : (
            <ul className="divide-y">
              {batches.map((batch) => (
                <li key={batch.id}>
                  <Link
                    to="/recipe-management/batches/$batchId"
                    params={{ batchId: batch.id }}
                    className="block space-y-1 rounded-md py-3 hover:bg-muted"
                  >
                    <span className="flex justify-between gap-4">
                      <span className="font-medium">{batch.item}</span>
                      <span className="font-semibold">
                        {percent(yieldPct(batch.actual, batch.expected))}
                      </span>
                    </span>
                    <span className="block text-sm text-muted-foreground">
                      Made {exactQuantity(batch.actual, batch.unit)}, expected{" "}
                      {exactQuantity(batch.expected, batch.unit)}. {batch.reference}
                      {batch.status === "pending" && ", waiting for approval"}.
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Portion discrepancies" description="In the selected period">
          {portions.length === 0 ? (
            <Nothing>No portion discrepancy in this period.</Nothing>
          ) : (
            <ul className="divide-y">
              {portions.map((entry) => (
                <li key={`${entry.itemId}-${entry.branchId}`} className="py-3 first:pt-0 last:pb-0">
                  <Link
                    to="/recipe-management/portions"
                    search={{
                      branch: entry.branchId,
                      range: "custom",
                      from: range.from,
                      to: range.to,
                    }}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {entry.name}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {entry.outside} of {entry.checks} checks outside the limit. Average{" "}
                    {entry.averagePct > 0 && "+"}
                    {percent(entry.averagePct)}.
                    {entry.cost !== null && ` Estimated cost difference ${pesoExact(entry.cost)}.`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel
          title="Costs to complete"
          description="Nothing without a known cost is treated as free"
        >
          {rows.filter((row) => row.problem).length === 0 ? (
            <Nothing>Every item in this view has a recipe, cost and price.</Nothing>
          ) : (
            <ul className="divide-y">
              {rows
                .filter((row) => row.problem)
                .slice(0, 10)
                .map((row) => (
                  <li key={row.key} className="py-3 first:pt-0 last:pb-0">
                    <Link
                      to="/menu-management/items/$itemId"
                      params={{ itemId: row.itemId }}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {row.label}
                    </Link>
                    <p className="text-sm text-destructive">{row.problem}</p>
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
function Nothing({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground">{children}</p>;
}
function Ranked({
  rows,
  labelOf,
  kind,
}: {
  rows: CostRow[];
  labelOf: ((id: string) => string) | undefined;
  kind: "cost" | "profit";
}) {
  if (rows.length === 0)
    return <Nothing>No complete costs yet. Add menu items, prices and recipes first.</Nothing>;
  return (
    <ol className="space-y-4">
      {rows.map((row) => (
        <li key={row.key} className="space-y-1">
          <div className="flex items-baseline justify-between gap-4">
            <Link
              to="/menu-management/items/$itemId"
              params={{ itemId: row.itemId }}
              className="min-w-0 font-medium underline-offset-4 hover:underline"
            >
              {row.label}
            </Link>
            <strong
              className={`shrink-0 tabular-nums ${kind === "cost" && row.overTarget ? "text-destructive" : ""}`}
            >
              {kind === "cost" ? percent(row.foodPct ?? 0) : pesoExact(row.contribution ?? 0)}
            </strong>
          </div>
          <p className="text-sm text-muted-foreground">
            {labelOf && `${labelOf(row.branchId)}. `}
            {kind === "cost"
              ? `Target ${percent(row.targetPct)}. Food ${pesoExact(row.food ?? 0)}, price ${pesoExact(row.price ?? 0)}.`
              : `Price ${pesoExact(row.price ?? 0)}, food and packaging ${pesoExact(row.direct ?? 0)}.`}
          </p>
          {kind === "cost" && (
            <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div
                className={`h-full rounded-full ${row.overTarget ? "bg-destructive" : "bg-primary"}`}
                style={{ width: `${Math.min(row.foodPct ?? 0, 100)}%` }}
              />
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
