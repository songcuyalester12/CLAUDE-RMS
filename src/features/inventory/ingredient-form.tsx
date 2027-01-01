import { useState } from "react";

import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { ingredientCategories, stockUnits, unitWord, type CategoryId } from "@/config/inventory";
import type { StockUnit } from "@/lib/format";
import { useInventoryAction, type Ingredient } from "./inventory-service";
import { metricFactor } from "./units";
import { useBranches } from "./use-branches";

const unitOptions = stockUnits.map((unit) => ({ value: unit.id, label: unit.name }));
const categoryOptions = ingredientCategories.map((item) => ({ value: item.id, label: item.name }));
const NO_LOCATION = "none";

interface IngredientFormProps {
  /** Leave out to add a new one. */
  ingredient?: Ingredient;
  /** Adds an item the kitchen makes itself, for this restaurant. It is never bought, so buying units are hidden. */
  preparedFor?: string;
  onSaved: (id: string, name: string) => void;
}

export function IngredientForm({ ingredient, preparedFor, onSaved }: IngredientFormProps) {
  const { branches: allBranches, labelOf, locationsOf } = useBranches();
  const save = useInventoryAction("saveIngredient");
  const restaurants = [
    ...new Map(allBranches.map((branch) => [branch.restaurantId, branch.restaurantName])),
  ].map(([value, label]) => ({ value, label }));

  const [id] = useState(() => ingredient?.id ?? crypto.randomUUID());
  const [restaurantId, setRestaurantId] = useState(
    ingredient?.restaurantId ??
      preparedFor ??
      (restaurants.length === 1 ? restaurants[0]?.value : undefined) ??
      "",
  );
  const [name, setName] = useState(ingredient?.name ?? "");
  const [category, setCategory] = useState<CategoryId | "">(
    ingredient?.category ?? (preparedFor ? "prepared" : ""),
  );
  const [baseUnit, setBaseUnit] = useState<StockUnit>(ingredient?.baseUnit ?? "kg");
  const [boughtIn, setPurchaseUnit] = useState<StockUnit>(ingredient?.purchaseUnit ?? "kg");
  const [perPurchase, setPerPurchase] = useState(String(ingredient?.unitsPerPurchase ?? ""));
  const [settings, setSettings] = useState<Record<string, { minimum: string; location: string }>>(
    () =>
      Object.fromEntries(
        (ingredient?.branches ?? []).map((branch) => [
          branch.branchId,
          {
            minimum: branch.minimumStock ? String(branch.minimumStock) : "",
            location: branch.storageLocationId ?? "",
          },
        ]),
      ),
  );
  const [problem, setProblem] = useState<string | null>(null);

  const purchaseUnit = preparedFor ? baseUnit : boughtIn;
  const fixed = metricFactor(baseUnit, purchaseUnit);
  const branches = allBranches.filter((branch) => branch.restaurantId === restaurantId);
  const settingOf = (branchId: string) => settings[branchId] ?? { minimum: "", location: "" };
  const change = (branchId: string, next: Partial<{ minimum: string; location: string }>) =>
    setSettings((current) => ({
      ...current,
      [branchId]: { ...(current[branchId] ?? { minimum: "", location: "" }), ...next },
    }));

  function submit() {
    setProblem(null);
    if (!restaurantId) return setProblem("Choose a restaurant.");
    if (!category) return setProblem("Choose a category.");
    save.mutate(
      {
        id,
        restaurantId,
        name,
        category,
        baseUnit,
        purchaseUnit,
        unitsPerPurchase: fixed ?? Number(perPurchase),
        branches: branches.map((branch) => ({
          branchId: branch.id,
          minimumStock: Number(settingOf(branch.id).minimum || 0),
          storageLocationId: settingOf(branch.id).location || null,
          averageCost: null,
        })),
      },
      {
        onSuccess: () => onSaved(id, name.trim()),
        onError: (error) =>
          setProblem(
            error.message.startsWith("This name")
              ? "This restaurant already has an ingredient with this name."
              : error.message,
          ),
      },
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        submit();
      }}
    >
      {!ingredient && !preparedFor && restaurants.length > 1 && (
        <SelectField
          label="Restaurant"
          value={restaurantId}
          onChange={setRestaurantId}
          options={restaurants}
          placeholder="Choose a restaurant"
        />
      )}
      <FormField
        label={preparedFor ? "Name of the prepared item" : "Ingredient name"}
        required
        maxLength={80}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      {!preparedFor && (
        <SelectField
          label="Category"
          value={category}
          onChange={setCategory}
          options={categoryOptions}
          placeholder="Choose a category"
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Count stock in"
          value={baseUnit}
          onChange={setBaseUnit}
          options={unitOptions}
          disabled={ingredient?.baseUnitLocked ?? false}
          {...(ingredient?.baseUnitLocked && { hint: "Fixed once stock is recorded." })}
        />
        {!preparedFor && (
          <SelectField
            label="Buy it in"
            value={purchaseUnit}
            onChange={setPurchaseUnit}
            options={unitOptions}
          />
        )}
      </div>
      {fixed === null && (
        <FormField
          label={`How many ${baseUnit} are in one ${unitWord(purchaseUnit)}?`}
          hint="Example: one sack of rice holds 25 kg."
          type="number"
          inputMode="decimal"
          min={0.000001}
          step="any"
          required
          value={perPurchase}
          onChange={(event) => setPerPurchase(event.target.value)}
        />
      )}
      {branches.map((branch) => (
        <fieldset key={branch.id} className="space-y-4 border-t pt-4">
          {branches.length > 1 && (
            <legend className="float-left mb-4 w-full font-medium">{labelOf(branch.id)}</legend>
          )}
          <div className="clear-both grid gap-4 sm:grid-cols-2">
            <FormField
              label={`Minimum stock (${baseUnit})`}
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={settingOf(branch.id).minimum}
              onChange={(event) => change(branch.id, { minimum: event.target.value })}
            />
            <SelectField
              label="Kept in"
              value={settingOf(branch.id).location || NO_LOCATION}
              onChange={(next) => change(branch.id, { location: next === NO_LOCATION ? "" : next })}
              options={[{ value: NO_LOCATION, label: "Not set" }, ...locationsOf(branch.id)]}
            />
          </div>
        </fieldset>
      ))}
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
