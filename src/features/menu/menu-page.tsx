import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { FilterSelect } from "@/components/shared/filter-select";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordStatus } from "@/components/shared/record-status";
import { RecordTable, type RecordColumn } from "@/components/shared/record-table";
import { SearchBox } from "@/components/shared/search-box";
import { Button } from "@/components/ui/button";
import { menuKindName, menuStatuses } from "@/config/menu";
import { useAccess } from "@/features/access/access-context";
import { useMenuCosts } from "@/features/costing/use-menu-costs";
import { useBranches } from "@/features/inventory/use-branches";
import { percent, pesoExact } from "@/lib/format";
import { cn } from "@/lib/utils";
import { MenuPhoto } from "./menu-photo";
import { menuQuery, photosQuery } from "./menu-service";
import { menuLook } from "./statuses";

export interface MenuSearch {
  q?: string;
  category?: string;
  status?: string;
  branch?: string;
}

/** One line per branch or size, named only when there are several. */
function Lines({ lines }: { lines: { key: string; label: string | null; value: string }[] }) {
  return lines.map((line) => (
    <span key={line.key} className="block">
      {line.label && <span className="text-muted-foreground">{line.label}: </span>}
      {line.value}
    </span>
  ));
}

export function MenuPage({
  search,
  onSearchChange,
}: {
  search: MenuSearch;
  onSearchChange: (search: MenuSearch) => void;
}) {
  const { can } = useAccess();
  const { labelOf, options: branches } = useBranches();
  const { data: menu } = useSuspenseQuery(menuQuery);
  const costs = useMenuCosts();
  const { data: photos = {} } = useQuery(
    photosQuery(menu.items.flatMap((item) => item.imagePath ?? [])),
  );
  const canManage = can("menu.manage");

  function update(next: { [Key in keyof MenuSearch]: string | undefined }) {
    const merged = { ...search, ...next };
    onSearchChange(
      Object.fromEntries(Object.entries(merged).filter(([, value]) => value && value !== "all")),
    );
  }

  const text = (search.q ?? "").trim().toLowerCase();
  const shown = menu.items.flatMap((item) => {
    const places = item.branches.filter(
      (place) =>
        (!search.branch || place.branchId === search.branch) &&
        (!search.status || place.status === search.status),
    );
    const matches =
      places.length > 0 &&
      (!search.category || item.category === search.category) &&
      (!text || `${item.name} ${item.code} ${item.category}`.toLowerCase().includes(text));
    return matches ? [{ item, places }] : [];
  });
  type Row = (typeof shown)[number];

  const categories = [...new Set(menu.categories.map((entry) => entry.name))];
  const branchName = (row: Row, id: string) => (row.item.branches.length > 1 ? labelOf(id) : null);

  const columns: RecordColumn<Row>[] = [
    {
      header: "Menu item",
      wide: true,
      cell: ({ item }) => (
        <Link
          to="/menu-management/items/$itemId"
          params={{ itemId: item.id }}
          className="flex items-center gap-3 rounded-md underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
        >
          <MenuPhoto
            url={item.imagePath ? photos[item.imagePath] : undefined}
            name=""
            className="w-14"
          />
          <span className="min-w-0">
            <span className="block text-base font-medium @4xl:text-sm">{item.name}</span>
            <span className="block text-muted-foreground">
              {item.code}
              {item.kind !== "dish" && `. ${menuKindName(item.kind)}`}
              {branches.length > 1 &&
                item.branches[0] &&
                item.branches.length === 1 &&
                `. ${labelOf(item.branches[0].branchId)}`}
            </span>
          </span>
        </Link>
      ),
    },
    { header: "Category", cell: ({ item }) => item.category },
    {
      header: "Price",
      numeric: true,
      cell: (row) => (
        <Lines
          lines={row.places.flatMap((place) =>
            row.item.sizes.map((size) => {
              const price = place.prices[size.id];
              const names = [
                branchName(row, place.branchId),
                row.item.sizes.length > 1 ? size.name : null,
              ].filter(Boolean);
              return {
                key: `${place.branchId}-${size.id}`,
                label: names.join(", ") || null,
                value: price ? pesoExact(price) : "Not set",
              };
            }),
          )}
        />
      ),
    },
    ...(can("costing.view")
      ? [
          {
            header: "Food cost",
            numeric: true,
            cell: (row: Row) => {
              const rows = costs.filter(
                (cost) =>
                  cost.itemId === row.item.id &&
                  row.places.some((place) => place.branchId === cost.branchId),
              );
              return rows.map((cost) => (
                <span
                  key={cost.key}
                  className={cn("block", cost.overTarget && "font-medium text-destructive")}
                >
                  {cost.foodPct === null
                    ? (cost.problem ?? "Not available")
                    : `${percent(cost.foodPct)}${cost.overTarget ? ", above target" : ""}`}
                </span>
              ));
            },
          },
        ]
      : []),
    {
      header: "Served",
      cell: ({ item }) =>
        item.dineIn && item.takeout
          ? "Dine-in and takeout"
          : item.dineIn
            ? "Dine-in only"
            : "Takeout only",
    },
    {
      header: "Status",
      cell: (row) =>
        row.places.map((place) => (
          <div key={place.branchId} className="mb-1 last:mb-0">
            {row.item.branches.length > 1 && (
              <span className="block text-xs text-muted-foreground">{labelOf(place.branchId)}</span>
            )}
            <RecordStatus {...menuLook(place.status)} />
          </div>
        )),
    },
  ];

  return (
    <div className="space-y-5">
      <PageIntro title="Menu items" description="What you sell, in each branch, and at what price.">
        {canManage && (
          <Button asChild className="h-11">
            <Link to="/menu-management/items/new">
              <Plus aria-hidden="true" /> Add menu item
            </Link>
          </Button>
        )}
      </PageIntro>
      <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
        <SearchBox value={search.q ?? ""} onChange={(q) => update({ q })} />
        <FilterSelect
          label="Category"
          value={search.category ?? "all"}
          onChange={(category) => update({ category })}
          options={[
            { value: "all", label: "All categories" },
            ...categories.map((name) => ({ value: name, label: name })),
          ]}
        />
        <FilterSelect
          label="Status"
          value={search.status ?? "all"}
          onChange={(status) => update({ status })}
          options={[
            { value: "all", label: "All" },
            ...menuStatuses.map((status) => ({ value: status.id, label: status.name })),
          ]}
        />
        {branches.length > 1 && (
          <FilterSelect
            label="Branch"
            value={search.branch ?? "all"}
            onChange={(branch) => update({ branch })}
            options={[{ value: "all", label: "All branches" }, ...branches]}
          />
        )}
      </div>
      {shown.length === 0 ? (
        <EmptyNote>
          {menu.items.length === 0
            ? "No menu items yet. Add the first dish to start costing it."
            : "No menu item matches these filters."}
        </EmptyNote>
      ) : (
        <RecordTable
          caption="Menu items"
          columns={columns}
          rows={shown}
          rowKey={(row) => row.item.id}
        />
      )}
    </div>
  );
}
