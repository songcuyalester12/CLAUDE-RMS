/** What a full card can be exchanged for. The choice goes straight to the cashier. */
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { cancelClaim, claimReward, type Card } from "./loyalty-service";

export function CardReward({
  card,
  data,
  onChange,
}: {
  card: string;
  data: Card;
  onChange: () => unknown;
}) {
  const [picked, setPicked] = useState<{ sizeId: string; name: string } | null>(null);
  const send = useMutation({
    mutationFn: claimReward,
    onSuccess: async () => {
      await onChange();
      setPicked(null);
    },
  });
  const cancel = useMutation({ mutationFn: cancelClaim, onSuccess: onChange });
  const problem = send.error?.message ?? cancel.error?.message;

  let content;
  if (data.claim) {
    content = (
      <>
        <p className="font-medium">Sent to the cashier:</p>
        <p className="text-xl font-semibold">{data.claim} (FREE)</p>
        <p className="text-sm text-muted-foreground">Please tell the cashier your name.</p>
        <Button
          variant="outline"
          className="h-11"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate(card)}
        >
          Cancel and choose again
        </Button>
      </>
    );
  } else if (picked) {
    content = (
      <>
        <p className="text-lg font-semibold">Send {picked.name} to the cashier?</p>
        <p className="text-sm text-muted-foreground">Do this when you are at the store.</p>
        <div className="flex justify-center gap-2">
          <Button
            className="h-11"
            disabled={send.isPending}
            onClick={() => send.mutate({ card, sizeId: picked.sizeId })}
          >
            Yes, send it
          </Button>
          <Button variant="outline" className="h-11" onClick={() => setPicked(null)}>
            Back
          </Button>
        </div>
      </>
    );
  } else {
    content = (
      <>
        <p className="text-sm font-medium">Tap your free item:</p>
        {data.rewardChoices.map((choice) => (
          <Button
            key={choice.sizeId}
            variant="outline"
            className="h-auto min-h-11 w-full whitespace-normal"
            onClick={() => {
              send.reset();
              setPicked(choice);
            }}
          >
            {choice.name}
          </Button>
        ))}
      </>
    );
  }
  return (
    <div className="space-y-2 text-center">
      {content}
      {problem && <p className="text-destructive">{problem}</p>}
    </div>
  );
}
