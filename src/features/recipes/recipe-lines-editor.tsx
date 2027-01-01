import { Plus, Trash2 } from "lucide-react";

import { FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { SwitchField } from "@/components/shared/switch-field";
import { Button } from "@/components/ui/button";
import { unitWord } from "@/config/inventory";
import { IngredientPicker } from "@/features/inventory/ingredient-picker";
import type { Ingredient } from "@/features/inventory/inventory-service";
import { unitFactor, usableUnits } from "@/features/inventory/units";
import { exactQuantity, pesoExact, unitCost, type StockUnit } from "@/lib/format";
import { stockQuantity, type CostedLine } from "./recipe-cost";
import type { RecipeInput } from "./recipes-service";

export interface RecipeLineDraft {
  key: string;
  ingredientId: string | null;
  quantity: string;
  unit: StockUnit | null;
  loss: string;
  isPackaging: boolean;
  takeoutOnly: boolean;
}

export function emptyRecipeLine(isPackaging: boolean): RecipeLineDraft {
  return {
    key: crypto.randomUUID(),
    ingredientId: null,
    quantity: isPackaging ? "1" : "",
    unit: null,
    loss: "",
    isPackaging,
    takeoutOnly: isPackaging,
  };
}

function lineUnit(line: RecipeLineDraft, item: Ingredient): StockUnit {
  if (line.unit && usableUnits(item).includes(line.unit)) return line.unit;
  // Kitchens weigh in grams and milliliters even when stock is kept in kilos and liters.
  if (item.baseUnit === "kg") return "g";
  return item.baseUnit === "L" ? "mL" : item.baseUnit;
}

/** The filled-in lines as they will be saved, and as they cost. Unfinished lines are left out of the cost. */
export function readRecipeLines(lines: readonly RecipeLineDraft[], options: readonly Ingredient[]) {
  const ready: (RecipeInput["lines"][number] & CostedLine)[] = [];
  let problem: string | null = null;
  for (const line of lines) {
    const item = options.find((option) => option.id === line.ingredientId);
    if (!item) continue;
    const quantity = Number(line.quantity);
    const lossPct = Number(line.loss || 0);
    const unit = lineUnit(line, item);
    const factor = unitFactor(item, unit);
    if (!(quantity > 0) || !factor) problem ??= `Enter the quantity of ${item.name}.`;
    else if (!(lossPct >= 0 && lossPct < 100)) {
      problem ??= `The preparation loss of ${item.name} must be from 0 to below 100%.`;
    } else {
      ready.push({
        ingredientId: item.id,
        name: item.name,
        quantity,
        unit,
        lossPct,
        baseQuantity: stockQuantity(quantity, factor, lossPct),
        isPackaging: line.isPackaging,
        takeoutOnly: line.isPackaging && line.takeoutOnly,
      });
    }
  }
  return { ready, problem };
}

interface RecipeLinesEditorProps {
  lines: RecipeLineDraft[];
  onChange: (lines: RecipeLineDraft[]) => void;
  /** Ingredients that may still be chosen here, without those used anywhere else in the recipe. */
  options: readonly Ingredient[];
  used: ReadonlySet<string>;
  isPackaging: boolean;
  /** Per stock unit in the branch whose cost is shown. Null for people who may not see costs. */
  unitCosts: Readonly<Record<string, number>> | null;
}

export function RecipeLinesEditor({
  lines,
  onChange,
  options,
  used,
  isPackaging,
  unitCosts,
}: RecipeLinesEditorProps) {
  const unused = options.filter((option) => !used.has(option.id));
  function change(key: string, next: Partial<RecipeLineDraft>) {
    onChange(lines.map((line) => (line.key === key ? { ...line, ...next } : line)));
  }
  return (
    <div className="space-y-3">
      <ul className="space-y-3">
        {lines.map((line, index) => {
          const item = options.find((option) => option.id === line.ingredientId);
          const unit = item ? lineUnit(line, item) : null;
          const factor = item && unit ? unitFactor(item, unit) : null;
          const loss = Number(line.loss || 0);
          const stock =
            factor && Number(line.quantity) > 0 && loss >= 0 && loss < 100
              ? stockQuantity(Number(line.quantity), factor, loss)
              : null;
          const cost = item && unitCosts ? (unitCosts[item.id] ?? null) : null;
          return (
            <li key={line.key}>
              <fieldset className="space-y-3 rounded-md border p-3 sm:p-4">
                <legend className="sr-only">
                  {isPackaging ? "Packaging" : "Ingredient"} {index + 1}
                </legend>
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <IngredientPicker
                      label={isPackaging ? "Packaging" : "Ingredient"}
                      placeholder={isPackaging ? "Choose packaging" : "Choose an ingredient"}
                      value={item?.id ?? null}
                      onChange={(ingredientId) => change(line.key, { ingredientId, unit: null })}
                      options={item ? [item, ...unused] : unused}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11"
                    aria-label={`Remove ${item?.name ?? `line ${index + 1}`}`}
                    onClick={() => onChange(lines.filter((other) => other.key !== line.key))}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <FormField
                    label="Quantity"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={line.quantity}
                    onChange={(event) => change(line.key, { quantity: event.target.value })}
                  />
                  <SelectField
                    label="Unit"
                    value={unit ?? ""}
                    disabled={!item}
                    onChange={(next) => change(line.key, { unit: next })}
                    options={(item ? usableUnits(item) : []).map((id) => ({
                      value: id,
                      label: unitWord(id),
                    }))}
                  />
                  {!isPackaging && (
                    <div className="col-span-2 sm:col-span-1">
                      <FormField
                        label="Lost in preparation (%)"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={99.99}
                        step={0.01}
                        placeholder="0"
                        value={line.loss}
                        onChange={(event) => change(line.key, { loss: event.target.value })}
                      />
                    </div>
                  )}
                </div>
                {isPackaging && (
                  <SwitchField
                    label="For takeout only"
                    checked={line.takeoutOnly}
                    onChange={(takeoutOnly) => change(line.key, { takeoutOnly })}
                  />
                )}
                {item && (stock !== null || unitCosts) && (
                  <div className="space-y-1 text-sm text-muted-foreground">
                    {stock !== null && (loss > 0 || unit !== item.baseUnit) && (
                      <p>Takes {exactQuantity(stock, item.baseUnit)} from stock.</p>
                    )}
                    {unitCosts &&
                      (cost === null ? (
                        <p className="font-medium text-destructive">
                          No cost yet. It is not counted as free: record its cost in Inventory.
                        </p>
                      ) : (
                        <p>
                          {unitCost(cost, item.baseUnit)}
                          {stock !== null && (
                            <>
                              . Cost here:{" "}
                              <strong className="font-semibold text-foreground tabular-nums">
                                {pesoExact(stock * cost)}
                              </strong>
                            </>
                          )}
                        </p>
                      ))}
                  </div>
                )}
              </fieldset>
            </li>
          );
        })}
      </ul>
      {unused.length > 0 && (
        <Button
          type="button"
          variant="outline"
          className="h-11 bg-card"
          onClick={() => onChange([...lines, emptyRecipeLine(isPackaging)])}
        >
          <Plus aria-hidden="true" /> {isPackaging ? "Add packaging" : "Add ingredient"}
        </Button>
      )}
    </div>
  );
}
