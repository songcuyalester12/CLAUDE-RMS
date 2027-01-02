import { useState } from "react";

import { FormDialog } from "@/components/shared/form-dialog";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { pesoExact } from "@/lib/format";
import { chosenOptions } from "./dish-options";
import { OptionButtons } from "./option-buttons";
import { dishName, type Pick, type SellableSize } from "./pos-service";

/** Asks for the flavor before a bundle goes on the order. */
export function ChoiceDialog({
  dish,
  onAdd,
  onOptions,
  onClose,
}: {
  dish: SellableSize | null;
  onAdd: (picks: Pick[], names: string[]) => void;
  onOptions: (ids: string[]) => void;
  onClose: () => void;
}) {
  return (
    <FormDialog
      title={dish ? dishName(dish) : ""}
      description={dish?.options.length ? "Tap the choice." : "Choose the flavor."}
      open={dish !== null}
      onClose={onClose}
    >
      {() =>
        !dish ? null : dish.options.length > 0 ? (
          <Options dish={dish} onAdd={onOptions} />
        ) : (
          <Choices dish={dish} onAdd={onAdd} />
        )
      }
    </FormDialog>
  );
}

function Options({ dish, onAdd }: { dish: SellableSize; onAdd: (ids: string[]) => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const { complete, extra } = chosenOptions(dish.options, chosen);
  return (
    <div className="space-y-4">
      <OptionButtons groups={dish.options} chosen={chosen} onChange={setChosen} />
      <Button className="h-12 w-full text-base" disabled={!complete} onClick={() => onAdd(chosen)}>
        Add to order · {pesoExact(dish.price + extra)}
      </Button>
    </div>
  );
}

function Choices({
  dish,
  onAdd,
}: {
  dish: SellableSize;
  onAdd: (picks: Pick[], names: string[]) => void;
}) {
  const slots = dish.choices.flatMap((choice) =>
    Array.from({ length: choice.picks }, (_, index) => ({
      key: `${choice.id}-${index}`,
      choice,
      label: choice.picks > 1 ? `${choice.label} ${index + 1}` : choice.label,
    })),
  );
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const done = slots.every((slot) => chosen[slot.key]);

  function add() {
    const picks = slots.map((slot) => ({
      choice_id: slot.choice.id,
      size_id: chosen[slot.key]!,
    }));
    // The same words the database will give back once saved.
    const totals = new Map<string, number>();
    for (const slot of slots) {
      const name = slot.choice.options.find((entry) => entry.sizeId === chosen[slot.key])!.name;
      totals.set(name, (totals.get(name) ?? 0) + slot.choice.perPick);
    }
    onAdd(
      picks,
      [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([name, n]) => `${n} x ${name}`),
    );
  }

  return (
    <div className="space-y-4">
      {slots.map((slot) => (
        <SelectField
          key={slot.key}
          label={
            slot.choice.perPick > 1 ? `${slot.label} (${slot.choice.perPick} pcs)` : slot.label
          }
          placeholder="Choose"
          value={chosen[slot.key] ?? ""}
          options={slot.choice.options
            .filter((option) => !option.soldOut)
            .map((option) => ({ value: option.sizeId, label: option.name }))}
          onChange={(value) => setChosen({ ...chosen, [slot.key]: value })}
        />
      ))}
      {dish.choices.some((choice) => choice.options.every((option) => option.soldOut)) && (
        <p className="text-sm font-medium text-destructive">All flavors are sold out.</p>
      )}
      <Button className="h-11 w-full" disabled={!done} onClick={add}>
        Add to order
      </Button>
    </div>
  );
}
