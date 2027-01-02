/** The cook or cashier writes down what the staff ate: from the menu, as ingredients, or as money. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { usableUnits } from "@/features/inventory/units";
import { useRecordAction } from "@/lib/database";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { optionsQuery, recordMeal, type MealOptions } from "./staff-meal-service";

const kinds = [
  { id: "menu", label: "From the menu" },
  { id: "ingredients", label: "Ingredients" },
  { id: "money", label: "Money only" },
] as const;
type Kind = (typeof kinds)[number]["id"];

export function StaffMealButton({ branchId }: { branchId: string }) {
  return (
    <FormDialog
      title="Staff meal"
      description="Food for the staff. It is not a sale."
      trigger={
        <Button variant="outline" className="h-11 bg-card">
          Staff meal
        </Button>
      }
    >
      {(close) => <MealDialog branchId={branchId} close={close} />}
    </FormDialog>
  );
}

function MealDialog({ branchId, close }: { branchId: string; close: () => void }) {
  const options = useQuery(optionsQuery(branchId));
  if (!options.data) {
    return <p className="text-muted-foreground">{options.error?.message ?? "Loading…"}</p>;
  }
  return <MealForm branchId={branchId} options={options.data} close={close} />;
}

interface Row {
  key: string;
  /** The dish or the ingredient. */
  id: string;
  quantity: string;
  unit: string;
}
const emptyRow = (): Row => ({ key: crypto.randomUUID(), id: "", quantity: "", unit: "" });

function MealForm({
  branchId,
  options,
  close,
}: {
  branchId: string;
  options: MealOptions;
  close: () => void;
}) {
  const record = useRecordAction(recordMeal);
  // One id for this form, so a second tap records it once.
  const [id] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<Kind>("menu");
  const [who, setWho] = useState("");
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"cash" | "gcash">("cash");
  const [problem, setProblem] = useState<string | null>(null);

  const setRow = (key: string, next: Partial<Row>) =>
    setRows((all) => all.map((row) => (row.key === key ? { ...row, ...next } : row)));
  const complete =
    kind === "money" ||
    rows.every((row) => row.id && Number(row.quantity) > 0 && (kind === "menu" || row.unit !== ""));

  return (
    <>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          setProblem(null);
          record
            .mutateAsync({
              id,
              branchId,
              kind,
              who,
              lines:
                kind === "menu"
                  ? rows.map((row) => ({ size_id: row.id, quantity: Number(row.quantity) }))
                  : kind === "ingredients"
                    ? rows.map((row) => ({
                        ingredient_id: row.id,
                        quantity: Number(row.quantity),
                        unit: row.unit,
                      }))
                    : [],
              amount: kind === "money" ? Number(amount) : null,
              method,
            })
            .then(() => {
              toast.success("Staff meal saved.");
              close();
            })
            .catch((error: Error) => setProblem(error.message));
        }}
      >
        <div className="grid grid-cols-3 gap-1">
          {kinds.map((option) => (
            <Button
              key={option.id}
              type="button"
              variant={kind === option.id ? "default" : "outline"}
              className={cn("h-auto min-h-11 px-1 whitespace-normal")}
              aria-pressed={kind === option.id}
              onClick={() => {
                setKind(option.id);
                setRows([emptyRow()]);
                setProblem(null);
              }}
            >
              {option.label}
            </Button>
          ))}
        </div>
        <FormField
          label="Who ate"
          placeholder="All staff, or names"
          required
          minLength={2}
          maxLength={100}
          value={who}
          onChange={(event) => setWho(event.target.value)}
        />
        {kind === "money" ? (
          <>
            <FormField
              label="Amount spent (₱)"
              type="number"
              inputMode="decimal"
              step={0.01}
              min={0.01}
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
            <SelectField
              label="Paid with"
              value={method}
              options={[
                { value: "cash", label: "Cash" },
                { value: "gcash", label: "GCash" },
              ]}
              onChange={setMethod}
            />
            <p className="text-sm text-muted-foreground">
              It is added to Expenses. If the money came from the drawer, also record it under Shift
              as cash taken out.
            </p>
          </>
        ) : (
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
        )}
        <FormError message={problem} />
        <Button type="submit" className="h-11 w-full" disabled={record.isPending || !complete}>
          {record.isPending ? "Saving…" : "Save staff meal"}
        </Button>
      </form>
      {options.today.length > 0 && (
        <div className="border-t pt-3">
          <h3 className="font-semibold">Already saved today</h3>
          <ul className="divide-y text-sm">
            {options.today.map((entry) => (
              <li key={entry.id} className="py-2">
                {entry.who}: {entry.kind === "money" ? "money" : entry.items.join(", ")}
                <span className="block text-muted-foreground">
                  By {entry.by}, {formatDateTime(entry.at)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
