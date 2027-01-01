import { DateRangeFilter } from "@/components/shared/date-range-filter";
import { FilterSelect } from "@/components/shared/filter-select";
import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { rangeSearch, type DashboardSearch, type ResolvedRange } from "@/lib/date-range";
import { manilaToday, shiftMonth } from "@/lib/dates";

export interface CostSearch extends DashboardSearch {
  restaurant?: string;
  category?: string;
  q?: string;
  show?: string;
}

export function CostFilters({
  search,
  onSearchChange,
  categories,
  range,
}: {
  search: CostSearch;
  onSearchChange: (search: CostSearch) => void;
  categories: readonly string[];
  /** Without it, no date filter: current costs have no period. */
  range?: ResolvedRange;
}) {
  const { access } = useAccess();
  const { options } = useBranches();
  const restaurants = new Map(
    access.branches.map((branch) => [branch.restaurantId, branch.restaurantName]),
  );
  const branches = options.filter(
    (branch) =>
      !search.restaurant ||
      access.branches.find((entry) => entry.id === branch.value)?.restaurantId ===
        search.restaurant,
  );
  function update(next: { [Key in keyof CostSearch]: string | undefined }) {
    onSearchChange(
      Object.fromEntries(
        Object.entries({ ...search, ...next }).filter(([, value]) => value && value !== "all"),
      ),
    );
  }
  const today = manilaToday();
  return (
    <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
      {restaurants.size > 1 && (
        <FilterSelect
          label="Restaurant"
          value={search.restaurant ?? "all"}
          onChange={(restaurant) => update({ restaurant, branch: undefined })}
          options={[
            { value: "all", label: "All restaurants" },
            ...[...restaurants].map(([value, label]) => ({ value, label })),
          ]}
        />
      )}
      {branches.length > 1 && (
        <FilterSelect
          label="Branch"
          value={search.branch ?? "all"}
          onChange={(branch) => update({ branch })}
          options={[{ value: "all", label: "All branches" }, ...branches]}
        />
      )}
      <FilterSelect
        label="Category"
        value={search.category ?? "all"}
        onChange={(category) => update({ category })}
        options={[
          { value: "all", label: "All categories" },
          ...categories.map((name) => ({ value: name, label: name })),
        ]}
      />
      {range && (
        <DateRangeFilter
          range={range}
          today={today}
          earliestDay={shiftMonth(today, -24)}
          onChange={(next) => {
            const { range: _, from, to, ...rest } = search;
            onSearchChange({
              ...rest,
              ...rangeSearch({ from: range.from, to: range.to, ...next }),
            });
          }}
        />
      )}
    </div>
  );
}
