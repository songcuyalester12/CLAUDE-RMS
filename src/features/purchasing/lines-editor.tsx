import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";

import { FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { unitWord } from "@/config/inventory";
import { IngredientPicker } from "@/features/inventory/ingredient-picker";
import { stockQuery, type Ingredient } from "@/features/inventory/inventory-service";
import { unitFactor, usableUnits } from "@/features/inventory/units";
import { pricesQuery } from "@/features/suppliers/suppliers-service";
import { exactQuantity, percent, pesoExact, unitCost, type StockUnit } from "@/lib/format";
import { percentChange } from "./amounts";
import type { PurchaseLineInput } from "./purchasing-service";

export interface DraftLine {
  key: string;
  ingredientId: string | null;
  quantity: string;
  unit: StockUnit | null;
  price: string;
}

export function emptyLine(ingredientId: string | null = null): DraftLine {
  return { key: crypto.randomUUID(), ingredientId, quantity: "", unit: null, price: "" };
}

/** Usually the unit it is bought in, unless another was chosen. */
function lineUnit(line: DraftLine, item: Ingredient): StockUnit {
  return line.unit && usableUnits(item).includes(line.unit) ? line.unit : item.purchaseUnit;
}

/** The filled-in lines, or the first problem found. Lines without an ingredient are left out. */
export function readLines(
  lines: readonly DraftLine[],
  options: readonly Ingredient[],
): PurchaseLineInput[] | string {
  const result: PurchaseLineInput[] = [];
  for (const line of lines) {
    const item = options.find((option) => option.id === line.ingredientId);
    if (!item) continue;
    const quantity = Number(line.quantity);
    const price = Number(line.price);
    if (!(quantity > 0)) return `Enter the quantity of ${item.name}.`;
    if (!(price > 0)) return `Enter the price of ${item.name}.`;
    result.push({ ingredientId: item.id, quantity, unit: lineUnit(line, item), price });
  }
  return result;
}

interface LinesEditorProps {
  lines: DraftLine[];
  onChange: (lines: DraftLine[]) => void;
  /** Ingredients that may be chosen. */
  options: readonly Ingredient[];
  branchId: string;
  alertPct: number;
  /** What the approved request allowed, shown under each line of an order. */
  allowed?: (ingredientId: string) => string | null;
}

export function LinesEditor({
  lines,
  onChange,
  options,
  branchId,
  alertPct,
  allowed,
}: LinesEditorProps) {
  const { data: stock = [] } = useQuery({
    ...stockQuery(branchId, null, null),
    enabled: branchId !== "",
  });
  const { data: prices = [] } = useQuery(pricesQuery);

  function change(key: string, next: Partial<DraftLine>) {
    onChange(lines.map((line) => (line.key === key ? { ...line, ...next } : line)));
  }

  const unused = options.filter((option) => !lines.some((line) => line.ingredientId === option.id));

  return (
    <div className="space-y-3">
      <ul className="space-y-3">
        {lines.map((line, index) => {
          const item = options.find((option) => option.id === line.ingredientId);
          const unit = item ? lineUnit(line, item) : null;
          const factor = item && unit ? unitFactor(item, unit) : null;
          const row = stock.find((entry) => entry.ingredientId === item?.id);
          const past = prices.find(
            (entry) => entry.ingredientId === item?.id && entry.branchId === branchId,
          );
          const base = factor && Number(line.price) > 0 ? Number(line.price) / factor : null;
          const rise = base && past ? percentChange(past.average, base) : 0;
          const limit = item && allowed?.(item.id);
          return (
            <li key={line.key}>
              <fieldset className="space-y-3 rounded-md border p-3 sm:p-4">
                <legend className="sr-only">Item {index + 1}</legend>
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <IngredientPicker
                      label="Ingredient"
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
                    aria-label={`Remove ${item?.name ?? `item ${index + 1}`}`}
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
                  <div className="col-span-2 sm:col-span-1">
                    <FormField
                      label={unit ? `Price per ${unitWord(unit)} (₱)` : "Price (₱)"}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      value={line.price}
                      onChange={(event) => change(line.key, { price: event.target.value })}
                    />
                  </div>
                </div>
                {item && unit && (
                  <div className="space-y-1 text-sm text-muted-foreground">
                    {limit && <p>{limit}</p>}
                    {row && (
                      <p>
                        In stock now:{" "}
                        <strong className="font-medium text-foreground">
                          {row.amounts
                            ? exactQuantity(row.amounts.current, item.baseUnit)
                            : "hidden during a count"}
                        </strong>
                        {row.minimum > 0 &&
                          `. Minimum: ${exactQuantity(row.minimum, item.baseUnit)}`}
                      </p>
                    )}
                    {unit !== item.baseUnit && factor && (
                      <p>
                        {Number(line.quantity) > 0 &&
                          `${exactQuantity(Number(line.quantity) * factor, item.baseUnit)} in total. `}
                        1 {unitWord(unit)} = {exactQuantity(factor, item.baseUnit)}
                        {base && `, so ${unitCost(base, item.baseUnit)}`}
                      </p>
                    )}
                    {past && (
                      <p>
                        Last paid: {unitCost(past.latest, item.baseUnit)}. Average:{" "}
                        {unitCost(past.average, item.baseUnit)}
                      </p>
                    )}
                    {rise > alertPct && (
                      <p className="font-medium text-destructive">
                        {percent(rise)} above the average price.
                      </p>
                    )}
                    {base && Number(line.quantity) > 0 && (
                      <p className="text-foreground">
                        Total:{" "}
                        <strong className="font-semibold tabular-nums">
                          {pesoExact(Number(line.quantity) * Number(line.price))}
                        </strong>
                      </p>
                    )}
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
          onClick={() => onChange([...lines, emptyLine()])}
        >
          <Plus aria-hidden="true" /> Add item
        </Button>
      )}
    </div>
  );
}
