import { Link } from "@tanstack/react-router";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { FilterSelect } from "@/components/shared/filter-select";
import { RecordTable, type RecordColumn } from "@/components/shared/record-table";
import { SearchBox } from "@/components/shared/search-box";
import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { percent, pesoExact } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CostFilters, type CostSearch } from "./cost-filters";
import { useMenuCosts, type CostRow } from "./use-menu-costs";

export function costMatches(row: CostRow, search: CostSearch): boolean {
  return (
    (!search.branch || row.branchId === search.branch) &&
    (!search.restaurant || row.item.restaurantId === search.restaurant) &&
    (!search.category || row.item.category === search.category)
  );
}

export function ItemCostsPage({
  search,
  onSearchChange,
}: {
  search: CostSearch;
  onSearchChange: (search: CostSearch) => void;
}) {
  const { can } = useAccess();
  const { labelOf, options } = useBranches();
  const costs = useMenuCosts();
  if (!can("costing.view")) return <EmptyNote>Your role cannot see food costs.</EmptyNote>;
  const text = (search.q ?? "").trim().toLowerCase();
  const shown = costs
    .filter(
      (row) =>
        costMatches(row, search) &&
        (!text || `${row.label} ${row.item.code}`.toLowerCase().includes(text)) &&
        (!search.show ||
          (search.show === "above" ? row.overTarget : search.show === "missing" && row.problem)),
    )
    .sort((a, b) => (b.foodPct ?? -1) - (a.foodPct ?? -1));
  const categories = [...new Set(costs.map((row) => row.item.category))].sort();
  const amount = (number: number | null) => (number === null ? "—" : pesoExact(number));
  const columns: RecordColumn<CostRow>[] = [
    {
      header: "Menu item",
      wide: true,
      cell: (row) => (
        <>
          <Link
            to="/menu-management/items/$itemId"
            params={{ itemId: row.itemId }}
            className="font-medium underline-offset-4 hover:underline"
          >
            {row.label}
          </Link>
          {options.length > 1 && (
            <span className="block text-muted-foreground">{labelOf(row.branchId)}</span>
          )}
          {row.problem && <span className="block text-destructive">{row.problem}</span>}
        </>
      ),
    },
    { header: "Selling price", numeric: true, cell: (row) => amount(row.price) },
    { header: "Price without VAT", numeric: true, cell: (row) => amount(row.net) },
    { header: "Food", numeric: true, cell: (row) => amount(row.food) },
    { header: "Packaging", numeric: true, cell: (row) => amount(row.packaging) },
    { header: "Direct product cost", numeric: true, cell: (row) => amount(row.direct) },
    {
      header: "Food cost %",
      numeric: true,
      cell: (row) => (
        <>
          <span className={cn(row.overTarget && "font-semibold text-destructive")}>
            {row.foodPct === null ? "—" : percent(row.foodPct)}
          </span>
          <span className="block text-xs text-muted-foreground">
            Target {percent(row.targetPct)}
          </span>
        </>
      ),
    },
    {
      header: "Direct cost %",
      numeric: true,
      cell: (row) => (row.directPct === null ? "—" : percent(row.directPct)),
    },
    { header: "Left after direct costs", numeric: true, cell: (row) => amount(row.contribution) },
    { header: "Recommended price", numeric: true, cell: (row) => amount(row.recommendedPrice) },
  ];
  return (
    <div className="space-y-5">
      <PageIntro
        title="Item costs"
        description="Today's recipe cost beside each size's approved selling price. No sales are assumed."
      />
      <CostFilters search={search} onSearchChange={onSearchChange} categories={categories} />
      <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
        <SearchBox value={search.q ?? ""} onChange={(q) => onSearchChange({ ...search, q })} />
        <FilterSelect
          label="Show"
          value={search.show ?? "all"}
          onChange={(show) => {
            const { show: _, ...rest } = search;
            onSearchChange(show === "all" ? rest : { ...rest, show });
          }}
          options={[
            { value: "all", label: "Every item" },
            { value: "above", label: "Above target food cost" },
            { value: "missing", label: "Missing recipe, cost or price" },
          ]}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Packaging uses takeout cost when the item can be taken out. “Left” is before wages, rent and
        other expenses. An item without a cost is left blank, never counted as free.
      </p>
      {shown.length === 0 ? (
        <EmptyNote>
          {costs.length === 0
            ? "No menu items yet. Add the first item and its recipe."
            : "No item matches these filters."}
        </EmptyNote>
      ) : (
        <RecordTable
          caption="Item costs"
          columns={columns}
          rows={shown}
          rowKey={(row) => row.key}
        />
      )}
    </div>
  );
}
