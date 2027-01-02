import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { FormError } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { cardQuery, setPin } from "./loyalty-service";
import { PinField } from "./pin-field";

/** Lets the customer open this card again later, on any phone. */
export function CardPin({ card, hasPin }: { card: string; hasPin: boolean }) {
  const client = useQueryClient();
  const [pin, setValue] = useState("");
  const [changing, setChanging] = useState(false);
  const save = useMutation({
    mutationFn: setPin,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: cardQuery(card).queryKey });
      setChanging(false);
      setValue("");
    },
  });

  if (hasPin && !changing) {
    return (
      <div className="text-center">
        {save.isSuccess && <p className="font-medium text-success">Your PIN is saved.</p>}
        <Button variant="link" className="h-11" onClick={() => setChanging(true)}>
          Change my PIN
        </Button>
      </div>
    );
  }
  return (
    <form
      className="space-y-3 rounded-lg border-2 border-primary bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ card, pin });
      }}
    >
      <p className="font-medium">
        {hasPin ? "Change your PIN" : "Create a PIN, so you can open your card next visit"}
      </p>
      <PinField label="New 4-digit PIN" value={pin} onChange={setValue} fresh />
      <FormError message={save.error?.message ?? null} />
      <Button type="submit" className="h-12 w-full" disabled={save.isPending || pin.length !== 4}>
        Save my PIN
      </Button>
    </form>
  );
}
