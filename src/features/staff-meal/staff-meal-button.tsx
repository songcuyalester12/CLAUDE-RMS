/** The cook or cashier writes down what the staff ate: from the menu, as ingredients, or as money. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { emptyRow, ItemRows, rowLines, rowsComplete, type Row } from "./item-rows";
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
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"cash" | "gcash">("cash");
  const [problem, setProblem] = useState<string | null>(null);

  const complete = kind === "money" || rowsComplete(kind, rows);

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
              lines: kind === "money" ? [] : rowLines(kind, rows),
              amount: kind === "money" ? Number(amount) : null,
              method,
            })
            .then((over) => {
              if (over) toast.warning("Saved. Today's staff meals are over the daily limit.");
              else toast.success("Staff meal saved.");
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
          <ItemRows kind={kind} rows={rows} setRows={setRows} options={options} />
        )}
        <FormError message={problem} />
        <Button type="submit" className="h-11 w-full" disabled={record.isPending || !complete}>
          {record.isPending ? "Saving…" : "Save staff meal"}
        </Button>
      </form>
      {options.overLimit && (
        <p className="text-sm font-medium text-warning">
          Today's staff meals are over the daily limit.
        </p>
      )}
      {options.today.length > 0 && (
        <div className="border-t pt-3">
          <h3 className="font-semibold">Already saved today</h3>
          <ul className="divide-y text-sm">
            {options.today.map((entry) => (
              <li key={entry.id} className="py-2">
                {entry.kind === "money" ? "Money only" : entry.items.join(", ")}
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
