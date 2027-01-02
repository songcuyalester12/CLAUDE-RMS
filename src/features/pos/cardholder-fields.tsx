import { FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { Cardholder } from "./pos-service";

export const complete = (holder: Cardholder) =>
  holder.name.trim().length >= 2 && holder.idNumber.trim().length >= 3 && holder.lineIds.length > 0;

/** The senior citizen and PWD cards shown for a bill, and who eats which dish. */
export function CardholderFields({
  holders,
  lines,
  isPromo,
  onChange,
}: {
  holders: Cardholder[];
  lines: readonly { id: string; name: string }[];
  /** The dish keeps its promo price even with a card. */
  isPromo: (lineId: string) => boolean;
  onChange: (holders: Cardholder[]) => void;
}) {
  const update = (index: number, next: Partial<Cardholder>) =>
    onChange(holders.map((holder, i) => (i === index ? { ...holder, ...next } : holder)));
  return (
    <>
      {holders.map((holder, index) => (
        <fieldset key={index} className="space-y-3 rounded-lg border p-3">
          <legend className="px-1 font-medium">Senior citizen or PWD</legend>
          <SelectField
            label="Card"
            value={holder.kind}
            options={[
              { value: "senior", label: "Senior citizen" },
              { value: "pwd", label: "PWD" },
            ]}
            onChange={(kind) => update(index, { kind })}
          />
          <FormField
            label="Name on the card"
            value={holder.name}
            onChange={(event) => update(index, { name: event.target.value })}
          />
          <FormField
            label="ID number"
            value={holder.idNumber}
            onChange={(event) => update(index, { idNumber: event.target.value })}
          />
          <p className="text-sm font-medium">Dishes this person eats</p>
          {lines.map((line) => {
            const taken = holders.some(
              (other, i) => i !== index && other.lineIds.includes(line.id),
            );
            return (
              <label key={line.id} className="flex min-h-11 items-center gap-3">
                <Checkbox
                  disabled={taken}
                  checked={holder.lineIds.includes(line.id)}
                  onCheckedChange={(checked) =>
                    update(index, {
                      lineIds:
                        checked === true
                          ? [...holder.lineIds, line.id]
                          : holder.lineIds.filter((x) => x !== line.id),
                    })
                  }
                />
                {line.name}
                {isPromo(line.id) &&
                  holder.lineIds.includes(line.id) &&
                  " (promo price is lower, so it is used)"}
              </label>
            );
          })}
          <Button
            type="button"
            variant="ghost"
            className="h-11"
            onClick={() => onChange(holders.filter((_, i) => i !== index))}
          >
            Remove this card
          </Button>
        </fieldset>
      ))}
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full bg-card"
        onClick={() =>
          onChange([...holders, { name: "", idNumber: "", kind: "senior", lineIds: [] }])
        }
      >
        Add senior citizen or PWD card
      </Button>
    </>
  );
}
