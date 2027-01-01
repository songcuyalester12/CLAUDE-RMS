import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { IngredientPicker } from "@/features/inventory/ingredient-picker";
import { useBranches } from "@/features/inventory/use-branches";
import { menuQuery, sizeLabel } from "@/features/menu/menu-service";
import { useRecordAction } from "@/lib/database";
import { exactQuantity, percent } from "@/lib/format";
import { recipesQuery, recordPortion, staffQuery } from "./recipes-service";

/** Weighs one served portion against the approved recipe. */
export function PortionForm({ close }: { close: () => void }) {
  const { options: branches, restaurantOf } = useBranches();
  const { data: menu } = useSuspenseQuery(menuQuery);
  const { data: recipes } = useSuspenseQuery(recipesQuery);
  const save = useRecordAction(recordPortion);
  const [id] = useState(() => crypto.randomUUID());
  const [branchId, setBranchId] = useState(branches.length === 1 ? (branches[0]?.value ?? "") : "");
  const [sizeId, setSizeId] = useState<string | null>(null);
  const [actual, setActual] = useState("");
  const [responsibleId, setResponsibleId] = useState("");
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const { data: staff = [] } = useQuery({ ...staffQuery(branchId), enabled: branchId !== "" });

  const choices = menu.items
    .filter((item) => item.restaurantId === restaurantOf(branchId))
    .flatMap((item) => {
      const now = recipes.find((recipe) => recipe.menuItemId === item.id)?.current;
      return item.sizes.flatMap((size) => {
        const servings = now?.sizes[size.id];
        if (!now?.servingSize || !now.servingUnit || !servings) return [];
        return [
          {
            id: size.id,
            name: sizeLabel(item, size.id),
            code: item.code,
            standard: now.servingSize * servings,
            unit: now.servingUnit,
            tolerancePct: now.tolerancePct,
          },
        ];
      });
    });
  const chosen = choices.find((entry) => entry.id === sizeId);
  const variance =
    chosen && Number(actual) > 0
      ? ((Number(actual) - chosen.standard) / chosen.standard) * 100
      : null;
  const outside =
    chosen !== undefined && variance !== null && Math.abs(variance) > chosen.tolerancePct + 1e-9;

  function submit() {
    setProblem(null);
    if (!branchId) return setProblem("Choose a branch.");
    if (!chosen) return setProblem("Choose the menu item.");
    if (!responsibleId) return setProblem("Choose who served it.");
    if (outside && reason.trim().length < 3) return setProblem("Write why the portion was off.");
    save
      .mutateAsync({
        id,
        branchId,
        sizeId: chosen.id,
        actual: Number(actual),
        responsibleId,
        reason,
      })
      .then((outcome) => {
        toast.success(
          outcome.isOutside
            ? `${outcome.reference} was saved and flagged.`
            : `${outcome.reference} was saved. The portion is within the limit.`,
        );
        close();
      })
      .catch((error: Error) => setProblem(error.message));
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {branches.length > 1 && (
        <SelectField
          label="Branch"
          value={branchId}
          options={branches}
          placeholder="Choose a branch"
          onChange={(next) => {
            setBranchId(next);
            setSizeId(null);
            setResponsibleId("");
          }}
        />
      )}
      {branchId !== "" && choices.length === 0 ? (
        <p className="text-muted-foreground">
          No menu item here has an approved recipe yet, so there is no standard to compare with.
        </p>
      ) : (
        <>
          <IngredientPicker
            label="Menu item"
            placeholder="Choose a menu item"
            value={sizeId}
            onChange={setSizeId}
            options={choices}
          />
          <FormField
            label={chosen ? `Measured portion (${chosen.unit})` : "Measured portion"}
            {...(chosen && {
              hint: `Standard: ${exactQuantity(chosen.standard, chosen.unit)}, up to ${percent(chosen.tolerancePct)} more or less.`,
            })}
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            required
            value={actual}
            onChange={(event) => setActual(event.target.value)}
          />
          {variance !== null && (
            <p className={outside ? "text-sm font-medium text-destructive" : "text-sm"}>
              {Math.abs(variance) < 0.05
                ? "Exactly the standard."
                : `${percent(Math.abs(variance))} ${variance > 0 ? "above" : "below"} the standard${outside ? ", outside the limit." : ", within the limit."}`}
            </p>
          )}
          <SelectField
            label="Served by"
            value={responsibleId}
            disabled={branchId === ""}
            onChange={setResponsibleId}
            options={staff.map((person) => ({ value: person.id, label: person.name }))}
          />
          <TextAreaField
            label={outside ? "Reason for the difference" : "Remarks (optional)"}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <FormError message={problem} />
          <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save portion check"}
          </Button>
        </>
      )}
    </form>
  );
}
