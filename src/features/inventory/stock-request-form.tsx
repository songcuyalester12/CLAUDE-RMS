import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { unitWord } from "@/config/inventory";
import { useAccess } from "@/features/access/access-context";
import { exactQuantity, pesoExact, unitCost, type StockUnit } from "@/lib/format";
import { IngredientPicker } from "./ingredient-picker";
import { ingredientsQuery, useInventoryAction } from "./inventory-service";
import { toBase, unitFactor, usableUnits } from "./units";
import { useBranches } from "./use-branches";

export interface StockRequestTarget {
  kind: "opening_balance" | "adjustment";
  ingredientId?: string;
  branchId?: string;
}

/** Opening stock and adjustments. The owner's are posted at once; everyone else's wait for approval. */
export function StockRequestForm({
  target,
  close,
}: {
  target: StockRequestTarget;
  close: () => void;
}) {
  const { access, can } = useAccess();
  const { data: ingredients } = useSuspenseQuery(ingredientsQuery);
  const { options: branches, locationsOf, restaurantOf } = useBranches();
  const request = useInventoryAction("requestStock");
  const opening = target.kind === "opening_balance";

  // Sent with the form, so pressing the button twice cannot record it twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const [branchId, setBranchId] = useState(
    target.branchId ?? (branches.length === 1 ? branches[0]?.value : undefined) ?? "",
  );
  const [ingredientId, setIngredientId] = useState<string | null>(target.ingredientId ?? null);
  const [chosenLocation, setChosenLocation] = useState("");
  const [direction, setDirection] = useState<"remove" | "add">("remove");
  const [amount, setAmount] = useState("");
  const [chosenUnit, setChosenUnit] = useState<StockUnit | null>(null);
  const [cost, setCost] = useState("");
  const [reason, setReason] = useState(opening ? "Opening stock" : "");
  const [problem, setProblem] = useState<string | null>(null);

  const targetRestaurant = ingredients.find(
    (item) => item.id === target.ingredientId,
  )?.restaurantId;
  const branchOptions = branches.filter(
    (branch) => !targetRestaurant || restaurantOf(branch.value) === targetRestaurant,
  );
  const available = ingredients.filter(
    (item) => item.isActive && item.restaurantId === restaurantOf(branchId),
  );
  const item = available.find((option) => option.id === ingredientId);
  const settings = item?.branches.find((branch) => branch.branchId === branchId);
  const locations = locationsOf(branchId);
  const usual = locations.find((option) => option.value === settings?.storageLocationId)?.value;
  const locationId = chosenLocation || usual || "";
  const units = item ? usableUnits(item) : [];
  const unit = (chosenUnit && units.includes(chosenUnit) ? chosenUnit : item?.baseUnit) ?? null;
  const base = item && unit && amount ? toBase(item, Number(amount), unit) : null;
  const factor = item && unit ? unitFactor(item, unit) : null;
  const askCost = opening && can("inventory.change_costs");

  function submit() {
    setProblem(null);
    if (!branchId) return setProblem("Choose a branch.");
    if (!item || !unit) return setProblem("Choose an ingredient.");
    if (!locationId) return setProblem("Choose a storage location.");
    const size = Number(amount);
    request.mutate(
      {
        requestId,
        kind: target.kind,
        branchId,
        locationId,
        ingredientId: item.id,
        quantity: opening || direction === "add" ? size : -size,
        unit,
        cost: askCost && cost ? Number(cost) : null,
        reason,
      },
      {
        onSuccess: (outcome) => {
          toast.success(
            outcome.status === "approved"
              ? `${item.name}: stock updated.`
              : `${outcome.reference} was sent for approval. Stock changes once it is approved.`,
          );
          close();
        },
        onError: (error) => setProblem(error.message),
      },
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {branchOptions.length > 1 && (
        <SelectField
          label="Branch"
          value={branchId}
          options={branchOptions}
          placeholder="Choose a branch"
          onChange={(next) => {
            setBranchId(next);
            setChosenLocation("");
          }}
        />
      )}
      <IngredientPicker
        label="Ingredient"
        value={item?.id ?? null}
        onChange={setIngredientId}
        options={available}
      />
      <SelectField
        label="Storage location"
        value={locationId}
        options={locations}
        placeholder="Choose where it is kept"
        onChange={setChosenLocation}
      />
      {!opening && (
        <SelectField
          label="What to do"
          value={direction}
          onChange={setDirection}
          options={[
            { value: "remove", label: "Take away from stock" },
            { value: "add", label: "Add to stock" },
          ]}
        />
      )}
      <div className="grid grid-cols-2 gap-3">
        <FormField
          label="Quantity"
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          required
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
        <SelectField
          label="Unit"
          value={unit ?? ""}
          disabled={!item}
          onChange={setChosenUnit}
          options={units.map((id) => ({ value: id, label: unitWord(id) }))}
        />
      </div>
      {askCost && unit && (
        <FormField
          label={`Cost of one ${unitWord(unit)} (₱)`}
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          required={settings?.averageCost == null}
          value={cost}
          onChange={(event) => setCost(event.target.value)}
          {...(settings?.averageCost != null && {
            hint: `Leave blank to use ${unitCost(settings.averageCost, item?.baseUnit ?? unit)}.`,
          })}
        />
      )}
      {item &&
        base !== null &&
        factor !== null &&
        (unit !== item.baseUnit || (askCost && cost)) && (
          <p className="rounded-md bg-muted px-3 py-2 text-sm" aria-live="polite">
            {unit !== item.baseUnit && `Recorded as ${exactQuantity(base, item.baseUnit)}. `}
            {askCost &&
              cost &&
              `${unitCost(Number(cost) / factor, item.baseUnit)}, ${pesoExact(Number(amount) * Number(cost))} in total.`}
          </p>
        )}
      <TextAreaField
        label="Reason"
        required
        minLength={3}
        placeholder={opening ? "" : "Example: broken bottle, wrong entry on Monday"}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={request.isPending}>
        {request.isPending
          ? "Saving…"
          : access.role === "owner"
            ? opening
              ? "Record opening stock"
              : "Record adjustment"
            : "Send for approval"}
      </Button>
    </form>
  );
}
