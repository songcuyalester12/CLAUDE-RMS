import { useState } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { unitWord } from "@/config/inventory";
import { unitCost } from "@/lib/format";
import { useInventoryAction, type Ingredient } from "./inventory-service";
import { unitFactor, usableUnits } from "./units";
import { useBranches } from "./use-branches";

/** Corrects the average cost in one branch. Recorded in the ledger and the audit log. */
export function CostForm({ ingredient, close }: { ingredient: Ingredient; close: () => void }) {
  const { labelOf } = useBranches();
  const save = useInventoryAction("setCost");
  const [requestId] = useState(() => crypto.randomUUID());
  const [branchId, setBranchId] = useState(ingredient.branches[0]?.branchId ?? "");
  const [unit, setUnit] = useState(ingredient.purchaseUnit);
  const [cost, setCost] = useState("");
  const [reason, setReason] = useState("");

  const current = ingredient.branches.find((branch) => branch.branchId === branchId)?.averageCost;
  const factor = unitFactor(ingredient, unit) ?? 1;

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(
          { requestId, branchId, ingredientId: ingredient.id, cost: Number(cost), unit, reason },
          {
            onSuccess: () => {
              toast.success(`Unit cost of ${ingredient.name} saved.`);
              close();
            },
          },
        );
      }}
    >
      {ingredient.branches.length > 1 && (
        <SelectField
          label="Branch"
          value={branchId}
          onChange={setBranchId}
          options={ingredient.branches.map((branch) => ({
            value: branch.branchId,
            label: labelOf(branch.branchId),
          }))}
        />
      )}
      <p className="rounded-md bg-muted px-3 py-2 text-sm">
        Current average: {current == null ? "not set" : unitCost(current, ingredient.baseUnit)}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <FormField
          label="New cost (₱)"
          type="number"
          inputMode="decimal"
          min={0.0001}
          step="any"
          required
          value={cost}
          onChange={(event) => setCost(event.target.value)}
          {...(cost &&
            unit !== ingredient.baseUnit && {
              hint: `= ${unitCost(Number(cost) / factor, ingredient.baseUnit)}`,
            })}
        />
        <SelectField
          label="For one"
          value={unit}
          onChange={setUnit}
          options={usableUnits(ingredient).map((id) => ({ value: id, label: unitWord(id) }))}
        />
      </div>
      <TextAreaField
        label="Reason"
        required
        minLength={3}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <FormError message={save.error?.message ?? null} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save cost"}
      </Button>
    </form>
  );
}
