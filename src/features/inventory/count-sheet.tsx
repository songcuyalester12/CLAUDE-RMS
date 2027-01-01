import { useSuspenseQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { EmptyNote } from "@/components/shared/page-intro";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { categoryName, unitWord } from "@/config/inventory";
import { exactQuantity, signedQuantity, type StockUnit } from "@/lib/format";
import { IngredientPicker } from "./ingredient-picker";
import {
  ingredientsQuery,
  useAutosaveCount,
  useInventoryAction,
  type CountLine,
  type CountLineInput,
  type StockCount,
} from "./inventory-service";
import { toBase, usableUnits } from "./units";
import { useBranches } from "./use-branches";

interface Entry {
  line: Omit<CountLine, "counted" | "variance" | "varianceValue">;
  quantity: string;
  unit: StockUnit;
  explanation: string;
}

function toInput(entry: Entry): CountLineInput {
  return {
    ingredient_id: entry.line.ingredientId,
    quantity: entry.quantity === "" ? null : Number(entry.quantity),
    unit: entry.unit,
    explanation: entry.explanation,
  };
}

/** The counting form. Each line is saved when the person moves on, so a closed phone loses nothing. */
export function CountSheet({ count }: { count: StockCount }) {
  const { data: ingredients } = useSuspenseQuery(ingredientsQuery);
  const { restaurantOf } = useBranches();
  const autosave = useAutosaveCount(count.id);
  const submit = useInventoryAction("submitCount");
  const [entries, setEntries] = useState<Entry[]>(() =>
    count.lines.map((line) => ({
      line,
      quantity: line.enteredQuantity === null ? "" : String(line.enteredQuantity),
      unit: line.unit,
      explanation: line.explanation ?? "",
    })),
  );
  const [savedIds, setSavedIds] = useState<ReadonlySet<string>>(
    () =>
      new Set(count.lines.filter((line) => line.counted !== null).map((line) => line.ingredientId)),
  );

  const missing = entries.filter((entry) => entry.quantity === "").length;
  const others = ingredients.filter(
    (item) =>
      item.isActive &&
      item.restaurantId === restaurantOf(count.branchId) &&
      !entries.some((entry) => entry.line.ingredientId === item.id),
  );

  function change(id: string, next: Partial<Entry>) {
    setEntries((current) =>
      current.map((entry) => (entry.line.ingredientId === id ? { ...entry, ...next } : entry)),
    );
    setSavedIds((current) => new Set([...current].filter((saved) => saved !== id)));
  }

  function save(entry: Entry) {
    const id = entry.line.ingredientId;
    if (savedIds.has(id) || Number(entry.quantity) < 0) return;
    autosave.mutate(toInput(entry), {
      onSuccess: () => setSavedIds((current) => new Set([...current, id])),
      onError: (error) => toast.error(error.message),
    });
  }

  function addIngredient(id: string | null) {
    const item = others.find((option) => option.id === id);
    if (!item) return;
    setEntries((current) => [
      ...current,
      {
        line: {
          ...item,
          ingredientId: item.id,
          enteredQuantity: null,
          unit: item.baseUnit,
          expected: count.expectedVisible ? 0 : null,
          explanation: null,
        },
        quantity: "",
        unit: item.baseUnit,
        explanation: "",
      },
    ]);
  }

  return (
    <div className="space-y-5">
      <p className="rounded-lg border border-dashed border-input bg-card px-4 py-3 text-sm">
        Enter what you really count. Leave an item blank if you did not count it, and type 0 if
        there is none.
      </p>
      {entries.length === 0 ? (
        <EmptyNote>
          Nothing is kept in this location yet. Add the ingredients you find here below.
        </EmptyNote>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {entries.map((entry) => (
            <SheetLine
              key={entry.line.ingredientId}
              entry={entry}
              saved={savedIds.has(entry.line.ingredientId) && entry.quantity !== ""}
              onChange={(next) => change(entry.line.ingredientId, next)}
              onUnitChange={(unit) => {
                change(entry.line.ingredientId, { unit });
                if (entry.quantity !== "") {
                  autosave.mutate(toInput({ ...entry, unit }), {
                    onSuccess: () =>
                      setSavedIds((current) => new Set([...current, entry.line.ingredientId])),
                    onError: (error) => toast.error(error.message),
                  });
                }
              }}
              onLeave={() => save(entry)}
            />
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <div className="max-w-sm">
          <IngredientPicker
            label="Found something else here?"
            value={null}
            onChange={addIngredient}
            options={others}
          />
        </div>
      )}
      <FormError message={submit.error?.message ?? null} />
      <ConfirmDialog
        trigger={
          <Button className="h-12 w-full text-base sm:w-auto sm:px-8" disabled={submit.isPending}>
            {submit.isPending ? "Sending…" : "Submit for approval"}
          </Button>
        }
        title="Submit this count?"
        description={
          missing > 0
            ? `${missing === 1 ? "1 item is" : `${missing} items are`} still blank and will be treated as not counted. You cannot change the count after this.`
            : "You cannot change the count after this. Stock changes only once it is approved."
        }
        confirmLabel="Submit"
        onConfirm={() =>
          submit.mutate(
            { id: count.id, lines: entries.map(toInput) },
            { onSuccess: () => toast.success("The count was sent for approval.") },
          )
        }
      />
    </div>
  );
}

interface SheetLineProps {
  entry: Entry;
  saved: boolean;
  onChange: (next: Partial<Entry>) => void;
  onUnitChange: (unit: StockUnit) => void;
  onLeave: () => void;
}

function SheetLine({ entry, saved, onChange, onUnitChange, onLeave }: SheetLineProps) {
  const { line } = entry;
  const base = entry.quantity === "" ? null : toBase(line, Number(entry.quantity), entry.unit);
  const variance = base === null || line.expected === null ? null : base - line.expected;
  return (
    <li
      className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_8rem_7rem] sm:items-end"
      onBlur={onLeave}
    >
      <div className="min-w-0 self-center">
        <h2 className="font-medium">{line.name}</h2>
        <p className="text-sm text-muted-foreground">
          {line.code}, {categoryName(line.category)}
        </p>
        {line.expected !== null && (
          <p className="text-sm">
            Expected {exactQuantity(line.expected, line.baseUnit)}
            {variance !== null && variance !== 0 && (
              <strong className="text-destructive">
                {" "}
                Difference {signedQuantity(variance, line.baseUnit)}
              </strong>
            )}
          </p>
        )}
        {saved && (
          <p className="flex items-center gap-1 text-sm text-success">
            <Check className="size-4" aria-hidden="true" /> Saved
            {base !== null &&
              entry.unit !== line.baseUnit &&
              `, ${exactQuantity(base, line.baseUnit)}`}
          </p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:contents">
        <FormField
          label="Counted"
          aria-label={`Counted ${line.name}`}
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          value={entry.quantity}
          onChange={(event) => onChange({ quantity: event.target.value })}
        />
        <SelectField
          label="Unit"
          value={entry.unit}
          onChange={onUnitChange}
          options={usableUnits(line).map((id) => ({ value: id, label: unitWord(id) }))}
        />
      </div>
      {(entry.explanation !== "" ||
        line.expected === null ||
        (variance !== null && variance !== 0)) && (
        <div className="sm:col-span-full">
          <FormField
            label={line.expected === null ? "Note (optional)" : "Explain the difference"}
            aria-label={`Note for ${line.name}`}
            maxLength={480}
            value={entry.explanation}
            onChange={(event) => onChange({ explanation: event.target.value })}
          />
        </div>
      )}
    </li>
  );
}
