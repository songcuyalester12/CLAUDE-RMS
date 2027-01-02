/** Rows of dishes or ingredients with amounts, shared by staff meals and wastage. */
import type { Dispatch, SetStateAction } from "react";

import { FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { usableUnits } from "@/features/inventory/units";
import type { MealLine, MealOptions } from "./staff-meal-service";

export interface Row {
  key: string;
  /** The dish or the ingredient. */
  id: string;
  quantity: string;
  unit: string;
}
export const emptyRow = (): Row => ({ key: crypto.randomUUID(), id: "", quantity: "", unit: "" });

type RowKind = "menu" | "ingredients";

export const rowsComplete = (kind: RowKind, rows: readonly Row[]) =>
  rows.every((row) => row.id && Number(row.quantity) > 0 && (kind === "menu" || row.unit !== ""));

export const rowLines = (kind: RowKind, rows: readonly Row[]): MealLine[] =>
  rows.map((row) =>
    kind === "menu"
      ? { size_id: row.id, quantity: Number(row.quantity) }
      : { ingredient_id: row.id, quantity: Number(row.quantity), unit: row.unit },
  );

export function ItemRows({
  kind,
  rows,
  setRows,
  options,
}: {
  kind: RowKind;
  rows: Row[];
  setRows: Dispatch<SetStateAction<Row[]>>;
  options: Pick<MealOptions, "dishes" | "ingredients">;
}) {
  const setRow = (key: string, next: Partial<Row>) =>
    setRows((all) => all.map((row) => (row.key === key ? { ...row, ...next } : row)));
  return (
    <>
      {rows.map((row, index) => {
        const ingredient = options.ingredients.find((item) => item.id === row.id);
        return (
          <div key={row.key} className="space-y-2 rounded-lg border p-3">
            <SelectField
              label={kind === "menu" ? `Dish ${index + 1}` : `Ingredient ${index + 1}`}
              value={row.id}
              options={
                kind === "menu"
                  ? options.dishes.map((dish) => ({ value: dish.sizeId, label: dish.name }))
                  : options.ingredients.map((item) => ({ value: item.id, label: item.name }))
              }
              onChange={(next) =>
                setRow(row.key, {
                  id: next,
                  unit: options.ingredients.find((item) => item.id === next)?.baseUnit ?? "",
                })
              }
            />
            <div className="grid grid-cols-2 gap-2">
              <FormField
                label={kind === "menu" ? "How many" : "How much"}
                type="number"
                inputMode="decimal"
                step={kind === "menu" ? 1 : 0.001}
                min={kind === "menu" ? 1 : 0.001}
                required
                value={row.quantity}
                onChange={(event) => setRow(row.key, { quantity: event.target.value })}
              />
              {ingredient && (
                <SelectField
                  label="Unit"
                  value={row.unit}
                  options={usableUnits(ingredient).map((unit) => ({
                    value: unit as string,
                    label: unit,
                  }))}
                  onChange={(unit) => setRow(row.key, { unit })}
                />
              )}
            </div>
            {rows.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                className="h-11"
                onClick={() => setRows(rows.filter((other) => other.key !== row.key))}
              >
                Remove
              </Button>
            )}
          </div>
        );
      })}
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full bg-card"
        onClick={() => setRows([...rows, emptyRow()])}
      >
        {kind === "menu" ? "Add another dish" : "Add another ingredient"}
      </Button>
    </>
  );
}
