import { Plus, Trash2, X } from "lucide-react";

import { FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { IngredientPicker } from "@/features/inventory/ingredient-picker";

export interface ChoiceDraft {
  key: string;
  label: string;
  picks: string;
  perPick: string;
  sizeIds: string[];
}

const emptyChoice = (): ChoiceDraft => ({
  key: crypto.randomUUID(),
  label: "Flavor",
  picks: "1",
  perPick: "1",
  sizeIds: [],
});

/** What the customer chooses when ordering, such as the wings flavor. */
export function BundleChoices({
  choices,
  options,
  onChange,
}: {
  choices: readonly ChoiceDraft[];
  options: readonly { id: string; name: string; code: string }[];
  onChange: (choices: ChoiceDraft[]) => void;
}) {
  const change = (key: string, next: Partial<ChoiceDraft>) =>
    onChange(choices.map((choice) => (choice.key === key ? { ...choice, ...next } : choice)));
  return (
    <Panel
      title="Customer chooses"
      description="Add each flavor as its own menu item with a recipe, so its stock is counted."
    >
      <div className="space-y-4">
        {choices.map((choice) => (
          <div key={choice.key} className="space-y-3 rounded-lg border p-3">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <FormField
                  label="Name of the choice"
                  maxLength={40}
                  required
                  value={choice.label}
                  onChange={(event) => change(choice.key, { label: event.target.value })}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label={`Remove the choice ${choice.label}`}
                onClick={() => onChange(choices.filter((other) => other.key !== choice.key))}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <FormField
                label="How many picks"
                type="number"
                inputMode="numeric"
                min={1}
                max={20}
                required
                value={choice.picks}
                onChange={(event) => change(choice.key, { picks: event.target.value })}
              />
              <FormField
                label="Each pick gives"
                type="number"
                inputMode="decimal"
                min={0.01}
                max={100}
                step={0.01}
                required
                value={choice.perPick}
                onChange={(event) => change(choice.key, { perPick: event.target.value })}
              />
            </div>
            {choice.sizeIds.length > 0 && (
              <ul className="flex flex-wrap gap-2">
                {choice.sizeIds.map((sizeId) => {
                  const name = options.find((entry) => entry.id === sizeId)?.name ?? "Item";
                  return (
                    <li key={sizeId}>
                      <Button
                        type="button"
                        variant="secondary"
                        className="h-11"
                        aria-label={`Remove ${name}`}
                        onClick={() =>
                          change(choice.key, {
                            sizeIds: choice.sizeIds.filter((other) => other !== sizeId),
                          })
                        }
                      >
                        {name} <X aria-hidden="true" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
            <IngredientPicker
              label="Add a flavor"
              placeholder="Choose a menu item"
              value={null}
              onChange={(next) =>
                next && change(choice.key, { sizeIds: [...choice.sizeIds, next] })
              }
              options={options.filter((entry) => !choice.sizeIds.includes(entry.id))}
            />
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="h-11 bg-card"
          onClick={() => onChange([...choices, emptyChoice()])}
        >
          <Plus aria-hidden="true" /> Add a choice
        </Button>
      </div>
    </Panel>
  );
}
