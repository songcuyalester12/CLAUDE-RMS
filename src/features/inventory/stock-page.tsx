import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { History, PackagePlus, SlidersHorizontal, TriangleAlert } from "lucide-react";

import { FilterSelect } from "@/components/shared/filter-select";
import { FormDialog } from "@/components/shared/form-dialog";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordTable, type RecordColumn } from "@/components/shared/record-table";
import { SearchBox } from "@/components/shared/search-box";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { categoryName, ingredientCategories } from "@/config/inventory";
import { useAccess } from "@/features/access/access-context";
import { addDays, manilaToday, startOfMonth } from "@/lib/dates";
import { exactQuantity, pesoExact, signedQuantity, unitCost } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BranchFilters } from "./branch-filters";
import { stockQuery, type StockRow } from "./inventory-service";
import { StockRequestForm } from "./stock-request-form";
import { useBranches } from "./use-branches";

export interface StockSearch {
  q?: string;
  category?: string;
  branch?: string;
  location?: string;
  status?: string;
  period?: string;
}

const periods = [
  { value: "today", label: "Today" },
  { value: "week", label: "Last 7 days" },
  { value: "month", label: "This month" },
  { value: "all", label: "Since the start" },
];

function periodStart(period: string): string | null {
  const today = manilaToday();
  if (period === "today") return today;
  if (period === "week") return addDays(today, -6);
  if (period === "all") return null;
  return startOfMonth(today);
}

/** Low, or empty although it should be kept in stock. */
function needsRestocking(row: StockRow): boolean {
  return row.status === "low" || (row.status === "out" && row.minimum > 0);
}

interface StockPageProps {
  search: StockSearch;
  onSearchChange: (search: StockSearch) => void;
}

export function StockPage({ search, onSearchChange }: StockPageProps) {
  const { can } = useAccess();
  const { labelOf, options: branches } = useBranches();
  const period = search.period ?? "month";
  const stock = useQuery({
    ...stockQuery(search.branch ?? null, search.location ?? null, periodStart(period)),
    placeholderData: keepPreviousData,
  });
  const showCosts = can("inventory.view_costs");
  const canAdjust = can("inventory.adjust");
  const update = (next: StockSearch) => onSearchChange({ ...search, ...next });

  const rows = stock.data ?? [];
  const low = rows.filter(needsRestocking);
  const text = (search.q ?? "").trim().toLowerCase();
  const shown = rows.filter(
    (row) =>
      (!text || `${row.name} ${row.code}`.toLowerCase().includes(text)) &&
      (!search.category || row.category === search.category) &&
      (!search.status ||
        (search.status === "low" ? needsRestocking(row) : row.status === search.status)),
  );
  const value = shown.reduce((sum, row) => sum + (row.value ?? 0), 0);

  const columns: RecordColumn<StockRow>[] = [
    {
      header: "Ingredient",
      wide: true,
      cell: (row) => (
        <>
          <span className="block text-base font-medium @4xl:text-sm">{row.name}</span>
          <span className="block text-muted-foreground">
            {row.code}, {categoryName(row.category)}
          </span>
          {branches.length > 1 && (
            <span className="block text-muted-foreground">{labelOf(row.branchId)}</span>
          )}
        </>
      ),
    },
    {
      header: "Current stock",
      numeric: true,
      cell: (row) =>
        row.amounts ? (
          <>
            <span className="block text-base font-semibold @4xl:text-sm">
              {exactQuantity(row.amounts.current, row.unit)}
            </span>
            {!search.location &&
              row.amounts.places.map((place) => (
                <span key={place.name} className="block text-xs text-muted-foreground">
                  {place.name}: {exactQuantity(place.quantity, row.unit)}
                </span>
              ))}
          </>
        ) : (
          <span className="text-muted-foreground">Hidden</span>
        ),
    },
    { header: "Status", cell: (row) => <StockStatus row={row} /> },
    amount("Opening", (row, amounts) => exactQuantity(amounts.opening, row.unit)),
    amount("Received", (row, amounts) => exactQuantity(amounts.received, row.unit)),
    amount("Released", (row, amounts) => exactQuantity(amounts.released, row.unit)),
    amount("Adjusted", (row, amounts) => signedQuantity(amounts.adjusted, row.unit)),
    {
      header: "Minimum",
      numeric: true,
      cell: (row) => (row.minimum > 0 ? exactQuantity(row.minimum, row.unit) : "Not set"),
    },
    ...(showCosts
      ? ([
          {
            header: "Average cost",
            numeric: true,
            cell: (row) =>
              row.averageCost === null ? "Not set" : unitCost(row.averageCost, row.unit),
          },
          {
            header: "Value",
            numeric: true,
            cell: (row) => (row.value === null ? "Hidden" : pesoExact(row.value)),
          },
        ] satisfies RecordColumn<StockRow>[])
      : []),
    {
      header: "Actions",
      wide: true,
      cell: (row) => (
        <div className="flex flex-wrap gap-2 @4xl:flex-nowrap @4xl:justify-end">
          {canAdjust && (
            <FormDialog
              title={`Adjust ${row.name}`}
              trigger={
                <Button
                  variant="outline"
                  className="h-10 bg-card @4xl:size-9 @4xl:p-0"
                  aria-label={`Adjust ${row.name}`}
                  title="Adjust stock"
                >
                  <SlidersHorizontal aria-hidden="true" />
                  <span className="@4xl:hidden">Adjust</span>
                </Button>
              }
            >
              {(close) => (
                <StockRequestForm
                  close={close}
                  target={{
                    kind: "adjustment",
                    ingredientId: row.ingredientId,
                    branchId: row.branchId,
                  }}
                />
              )}
            </FormDialog>
          )}
          <Button asChild variant="outline" className="h-10 bg-card @4xl:size-9 @4xl:p-0">
            <Link
              to="/inventory/movements"
              search={{ ingredient: row.ingredientId, branch: row.branchId }}
              aria-label={`Movements of ${row.name}`}
              title="See movements"
            >
              <History aria-hidden="true" />
              <span className="@4xl:hidden">Movements</span>
            </Link>
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageIntro title="Stock" description="Calculated from every recorded movement.">
        {canAdjust && (
          <>
            <FormDialog
              title="Record opening stock"
              description="What is on the shelf when you start using the system. Once per ingredient and storage location."
              trigger={
                <Button variant="outline" className="h-11 bg-card">
                  <PackagePlus aria-hidden="true" /> Opening stock
                </Button>
              }
            >
              {(close) => <StockRequestForm close={close} target={{ kind: "opening_balance" }} />}
            </FormDialog>
            <FormDialog
              title="Adjust stock"
              trigger={
                <Button className="h-11">
                  <SlidersHorizontal aria-hidden="true" /> Adjust stock
                </Button>
              }
            >
              {(close) => <StockRequestForm close={close} target={{ kind: "adjustment" }} />}
            </FormDialog>
          </>
        )}
      </PageIntro>

      {low.length > 0 && (
        <section
          aria-labelledby="low-stock"
          className="flex flex-col gap-3 rounded-lg border border-l-4 border-l-warning bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 gap-3">
            <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="low-stock" className="font-semibold">
                {low.length === 1 ? "1 ingredient needs" : `${low.length} ingredients need`}{" "}
                restocking
              </h2>
              <p className="text-sm">
                {low
                  .slice(0, 6)
                  .map((row) => row.name)
                  .join(", ")}
                {low.length > 6 && `, and ${low.length - 6} more`}
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            className="h-10 shrink-0 bg-card"
            onClick={() =>
              onSearchChange(
                search.status === "low"
                  ? { ...search, status: "" }
                  : { ...search, status: "low", q: "", category: "" },
              )
            }
          >
            {search.status === "low" ? "Show all" : "Show only these"}
          </Button>
        </section>
      )}

      <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
        <SearchBox value={search.q ?? ""} onChange={(q) => update({ q })} />
        <FilterSelect
          label="Category"
          value={search.category || "all"}
          onChange={(category) => update({ category: category === "all" ? "" : category })}
          options={[
            { value: "all", label: "All categories" },
            ...ingredientCategories.map((item) => ({ value: item.id, label: item.name })),
          ]}
        />
        <BranchFilters
          branch={search.branch}
          location={search.location}
          onChange={({ branch = "", location = "" }) => update({ branch, location })}
        />
        <FilterSelect
          label="Movements during"
          value={period}
          onChange={(next) => update({ period: next === "month" ? "" : next })}
          options={periods}
        />
      </div>

      {stock.isError ? (
        <EmptyNote>
          <p>Stock did not load.</p>
          <Button className="mt-4 h-11" onClick={() => void stock.refetch()}>
            Try again
          </Button>
        </EmptyNote>
      ) : stock.isPending ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : rows.length === 0 && !search.location ? (
        <EmptyNote>
          <p>No ingredients yet.</p>
          {can("inventory.manage") && (
            <Button asChild className="mt-4 h-11">
              <Link to="/inventory/ingredients">Add your first ingredient</Link>
            </Button>
          )}
        </EmptyNote>
      ) : shown.length === 0 ? (
        <EmptyNote>No ingredient matches these filters.</EmptyNote>
      ) : (
        <div className={cn("space-y-3", stock.isPlaceholderData && "opacity-60")}>
          <p className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <span>{shown.length === 1 ? "1 ingredient" : `${shown.length} ingredients`}</span>
            {showCosts && (
              <span>
                Total inventory value{" "}
                <strong className="ml-1 text-xl font-semibold tabular-nums">
                  {pesoExact(value)}
                </strong>
              </span>
            )}
          </p>
          {rows.some((row) => !row.amounts) && (
            <p className="text-sm text-muted-foreground">
              Stock is hidden while a blind count is open, until it is approved.
            </p>
          )}
          <RecordTable
            caption="Stock per ingredient"
            columns={columns}
            rows={shown}
            rowKey={(row) => `${row.branchId}-${row.ingredientId}`}
          />
        </div>
      )}
    </div>
  );
}

function amount(
  header: string,
  show: (row: StockRow, amounts: NonNullable<StockRow["amounts"]>) => string,
): RecordColumn<StockRow> {
  return {
    header,
    numeric: true,
    cell: (row) => (row.amounts ? show(row, row.amounts) : "Hidden"),
  };
}

function StockStatus({ row }: { row: StockRow }) {
  if (row.status === "counting") return <Badge variant="secondary">Being counted</Badge>;
  if (row.status === "out") {
    return (
      <Badge variant="outline" className="border-destructive whitespace-nowrap text-destructive">
        No stock
      </Badge>
    );
  }
  if (row.status === "low") {
    return (
      <Badge variant="outline" className="border-warning text-warning">
        Low
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-success text-success">
      Good
    </Badge>
  );
}
