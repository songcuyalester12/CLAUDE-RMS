import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useRecordAction } from "@/lib/database";
import type { Serving } from "./group-lines";
import { splitOrder } from "./pos-service";

/** Moves one customer's dishes to a bill of their own. */
export function SplitDialog({
  lines,
  disabled,
  onSplit,
}: {
  lines: readonly Serving[];
  disabled: boolean;
  /** Saves the order first, then gives back its id. */
  onSplit: {
    save: () => Promise<string>;
    open: (newId: string) => void;
  };
}) {
  return (
    <FormDialog
      title="Split the bill by dish"
      description="The chosen dishes move to a new bill for the same table."
      trigger={
        <Button variant="outline" className="h-11 w-full bg-card" disabled={disabled}>
          Split bill by dish
        </Button>
      }
    >
      {(close) => <SplitForm lines={lines} actions={onSplit} close={close} />}
    </FormDialog>
  );
}

function SplitForm({
  lines,
  actions,
  close,
}: {
  lines: readonly Serving[];
  actions: { save: () => Promise<string>; open: (newId: string) => void };
  close: () => void;
}) {
  const split = useRecordAction(splitOrder);
  const [newId] = useState(() => crypto.randomUUID());
  const [picked, setPicked] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(null);
        if (picked.length === 0) return setProblem("Choose at least one dish.");
        actions
          .save()
          .then((id) => split.mutateAsync({ id, newId, lineIds: picked }))
          .then(() => {
            toast.success("New bill made. Take its payment now.");
            close();
            actions.open(newId);
          })
          .catch((error: Error) => setProblem(error.message));
      }}
    >
      <ul>
        {lines.map((line) => (
          <li key={line.id}>
            <label className="flex min-h-11 items-center gap-3">
              <Checkbox
                checked={picked.includes(line.id)}
                onCheckedChange={(checked) =>
                  setPicked(
                    checked === true ? [...picked, line.id] : picked.filter((x) => x !== line.id),
                  )
                }
              />
              {line.name}
            </label>
          </li>
        ))}
      </ul>
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={split.isPending}>
        Move to a new bill
      </Button>
    </form>
  );
}
