import { useSuspenseQuery } from "@tanstack/react-query";
import { Pencil, PhilippinePeso, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FilterSelect } from "@/components/shared/filter-select";
import { FormDialog } from "@/components/shared/form-dialog";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordTable, type RecordColumn } from "@/components/shared/record-table";
import { SearchBox } from "@/components/shared/search-box";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { categoryName, ingredientCategories, unitWord } from "@/config/inventory";
import { useAccess } from "@/features/access/access-context";
import { exactQuantity, unitCost } from "@/lib/format";
import { CostForm } from "./cost-form";
import { IngredientForm } from "./ingredient-form";
import {
  ingredientsQuery,
  locationsQuery,
  useInventoryAction,
  type Ingredient,
} from "./inventory-service";
import { StockRequestForm } from "./stock-request-form";
import { useBranches } from "./use-branches";

export interface IngredientSearch {
  q?: string;
  category?: string;
  restaurant?: string;
  show?: string;
}

interface IngredientsPageProps {
  search: IngredientSearch;
  onSearchChange: (search: IngredientSearch) => void;
}

export function IngredientsPage({ search, onSearchChange }: IngredientsPageProps) {
  const { access, can } = useAccess();
  const { data: ingredients } = useSuspenseQuery(ingredientsQuery);
  const { data: locations } = useSuspenseQuery(locationsQuery);
  const { labelOf } = useBranches();
  const [openingFor, setOpeningFor] = useState<string | null>(null);
  const canManage = can("inventory.manage");
  const canChangeCost = can("inventory.change_costs");
  const update = (next: IngredientSearch) => onSearchChange({ ...search, ...next });

  const restaurants = new Map(
    access.branches.map((branch) => [branch.restaurantId, branch.restaurantName]),
  );
  const text = (search.q ?? "").trim().toLowerCase();
  const shown = ingredients.filter(
    (item) =>
      (!text || `${item.name} ${item.code}`.toLowerCase().includes(text)) &&
      (!search.category || item.category === search.category) &&
      (!search.restaurant || item.restaurantId === search.restaurant) &&
      (search.show === "all" || item.isActive === (search.show !== "inactive")),
  );

  /** One line per branch, with the branch named only when the restaurant has several. */
  function perBranch(item: Ingredient, show: (branch: Ingredient["branches"][number]) => string) {
    return item.branches.map((branch) => (
      <span key={branch.branchId} className="block">
        {item.branches.length > 1 && (
          <span className="text-muted-foreground">{labelOf(branch.branchId)}: </span>
        )}
        {show(branch)}
      </span>
    ));
  }

  const columns: RecordColumn<Ingredient>[] = [
    {
      header: "Ingredient",
      wide: true,
      cell: (item) => (
        <>
          <span className="block text-base font-medium @4xl:text-sm">{item.name}</span>
          <span className="block text-muted-foreground">{item.code}</span>
          {restaurants.size > 1 && (
            <span className="block text-muted-foreground">
              {restaurants.get(item.restaurantId)}
            </span>
          )}
        </>
      ),
    },
    { header: "Category", cell: (item) => categoryName(item.category) },
    { header: "Counted in", cell: (item) => item.baseUnit },
    {
      header: "Bought in",
      cell: (item) =>
        item.purchaseUnit === item.baseUnit
          ? item.purchaseUnit
          : `1 ${unitWord(item.purchaseUnit)} = ${exactQuantity(item.unitsPerPurchase, item.baseUnit)}`,
    },
    ...(can("inventory.view_costs")
      ? [
          {
            header: "Average cost",
            numeric: true,
            cell: (item: Ingredient) =>
              perBranch(item, (branch) =>
                branch.averageCost === null
                  ? "Not set"
                  : unitCost(branch.averageCost, item.baseUnit),
              ),
          },
        ]
      : []),
    {
      header: "Minimum stock",
      numeric: true,
      cell: (item) =>
        perBranch(item, (branch) =>
          branch.minimumStock > 0 ? exactQuantity(branch.minimumStock, item.baseUnit) : "Not set",
        ),
    },
    {
      header: "Kept in",
      cell: (item) =>
        perBranch(
          item,
          (branch) =>
            locations.find((location) => location.id === branch.storageLocationId)?.name ??
            "Not set",
        ),
    },
    { header: "Status", cell: (item) => <StatusBadge active={item.isActive} /> },
    ...(canManage || canChangeCost
      ? [
          {
            header: "Actions",
            wide: true,
            cell: (item: Ingredient) => (
              <div className="flex flex-wrap gap-2">
                {canManage && (
                  <FormDialog
                    title={`Edit ${item.name}`}
                    trigger={
                      <Button
                        variant="outline"
                        className="h-10 bg-card"
                        aria-label={`Edit ${item.name}`}
                      >
                        <Pencil aria-hidden="true" /> Edit
                      </Button>
                    }
                  >
                    {(close) => (
                      <IngredientForm
                        ingredient={item}
                        onSaved={() => {
                          toast.success("Ingredient saved.");
                          close();
                        }}
                      />
                    )}
                  </FormDialog>
                )}
                {canChangeCost && item.isActive && (
                  <FormDialog
                    title={`Unit cost of ${item.name}`}
                    description="Use this only to correct a cost. The value of the stock changes, the quantity does not."
                    trigger={
                      <Button
                        variant="outline"
                        className="h-10 bg-card"
                        aria-label={`Change cost of ${item.name}`}
                      >
                        <PhilippinePeso aria-hidden="true" /> Cost
                      </Button>
                    }
                  >
                    {(close) => <CostForm ingredient={item} close={close} />}
                  </FormDialog>
                )}
                {canManage && <ActiveButton item={item} />}
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <PageIntro
        title="Ingredients"
        description="Everything you keep in stock, and how it is measured."
      >
        {canManage && (
          <FormDialog
            title="Add ingredient"
            description="The ingredient code is created automatically."
            trigger={
              <Button className="h-11">
                <Plus aria-hidden="true" /> Add ingredient
              </Button>
            }
          >
            {(close) => (
              <IngredientForm
                onSaved={(id, name) => {
                  toast.success(`${name} was added.`, {
                    action: { label: "Record opening stock", onClick: () => setOpeningFor(id) },
                    duration: 10_000,
                  });
                  close();
                }}
              />
            )}
          </FormDialog>
        )}
      </PageIntro>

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
        {restaurants.size > 1 && (
          <FilterSelect
            label="Restaurant"
            value={search.restaurant || "all"}
            onChange={(restaurant) =>
              update({ restaurant: restaurant === "all" ? "" : restaurant })
            }
            options={[
              { value: "all", label: "All restaurants" },
              ...[...restaurants].map(([value, label]) => ({ value, label })),
            ]}
          />
        )}
        <FilterSelect
          label="Status"
          value={search.show || "active"}
          onChange={(show) => update({ show: show === "active" ? "" : show })}
          options={[
            { value: "active", label: "Active" },
            { value: "inactive", label: "Deactivated" },
            { value: "all", label: "All" },
          ]}
        />
      </div>

      {shown.length === 0 ? (
        <EmptyNote>
          {ingredients.length === 0
            ? "No ingredients yet. Add the first one to start tracking stock."
            : "No ingredient matches these filters."}
        </EmptyNote>
      ) : (
        <RecordTable
          caption="Ingredients"
          columns={columns}
          rows={shown}
          rowKey={(item) => item.id}
        />
      )}

      <FormDialog
        title="Record opening stock"
        open={openingFor !== null}
        onClose={() => setOpeningFor(null)}
      >
        {(close) =>
          openingFor && (
            <OpeningForm
              ingredient={ingredients.find((item) => item.id === openingFor)}
              close={close}
            />
          )
        }
      </FormDialog>
    </div>
  );
}

function OpeningForm({
  ingredient,
  close,
}: {
  ingredient: Ingredient | undefined;
  close: () => void;
}) {
  if (!ingredient) return null;
  const branchId = ingredient.branches.length === 1 ? ingredient.branches[0]?.branchId : undefined;
  return (
    <StockRequestForm
      close={close}
      target={{
        kind: "opening_balance",
        ingredientId: ingredient.id,
        ...(branchId && { branchId }),
      }}
    />
  );
}

function ActiveButton({ item }: { item: Ingredient }) {
  const setActive = useInventoryAction("setIngredientActive");
  const change = (isActive: boolean) =>
    setActive.mutate(
      { id: item.id, isActive },
      {
        onSuccess: () =>
          toast.success(`${item.name} was ${isActive ? "reactivated" : "deactivated"}.`),
        onError: (error) => toast.error(error.message),
      },
    );
  if (!item.isActive) {
    return (
      <Button
        variant="outline"
        className="h-10 bg-card"
        disabled={setActive.isPending}
        onClick={() => change(true)}
      >
        Reactivate
      </Button>
    );
  }
  return (
    <ConfirmDialog
      trigger={
        <Button
          variant="ghost"
          className="h-10 text-destructive hover:text-destructive"
          disabled={setActive.isPending}
        >
          Deactivate
        </Button>
      }
      title={`Deactivate ${item.name}?`}
      description="It can no longer be stocked or counted. Its history stays. This works only when its stock is zero."
      confirmLabel="Deactivate"
      onConfirm={() => change(false)}
    />
  );
}
