/** The loyalty card of one order, at the counter. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { pesoExact } from "@/lib/format";
import {
  attachCard,
  findCard,
  orderLoyaltyQuery,
  redeemReward,
  type Card,
} from "./loyalty-service";
import { ScanButton } from "./scan-button";

type Eligible = { lineId: string; name: string; price: number };

interface Props {
  orderId: string;
  branchId: string;
  paid: boolean;
  /** Dishes added on this screen that are not saved yet. */
  unsaved: boolean;
}

export function OrderLoyalty(props: Props) {
  const state = useQuery(orderLoyaltyQuery(props.orderId));
  if (!state.data?.on) return null;
  const member = state.data.member;
  return (
    <FormDialog
      title="Loyalty card"
      trigger={
        <Button variant="outline" className="h-11">
          {member ? `Card: ${member.name} (${member.stamps}/${member.needed})` : "Loyalty card"}
        </Button>
      }
    >
      {() => (
        <Panel
          {...props}
          member={member}
          rewardUsed={state.data.rewardUsed}
          eligible={state.data.eligible}
        />
      )}
    </FormDialog>
  );
}

function Panel({
  orderId,
  branchId,
  paid,
  unsaved,
  member,
  rewardUsed,
  eligible,
}: Props & { member: Card | null; rewardUsed: boolean; eligible: Eligible[] }) {
  const attach = useRecordAction(attachCard);
  const redeem = useRecordAction(redeemReward);
  const search = useRecordAction(findCard);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const failed = (error: Error) => setProblem(error.message);

  function find(value: string) {
    setProblem(null);
    search
      .mutateAsync({ branchId, text: value })
      .then((card) => {
        if (!card) return setProblem("No card found. The customer can join with the store QR.");
        return attach.mutateAsync({ orderId, memberId: card.id }).then(() => {
          setText("");
          toast.success(
            paid ? "Stamp counted if the order reached the minimum." : "Card added to this order.",
          );
        });
      })
      .catch(failed);
  }

  if (!member) {
    return (
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          find(text);
        }}
      >
        <ScanButton onScan={find} />
        <FormField
          label="Mobile number"
          type="tel"
          inputMode="numeric"
          required
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <FormError message={problem} />
        <Button
          type="submit"
          className="h-11 w-full"
          disabled={search.isPending || attach.isPending}
        >
          Find card
        </Button>
      </form>
    );
  }
  const full = member.stamps >= member.needed;
  return (
    <div className="space-y-3">
      <p className="text-lg font-semibold">{member.name}</p>
      <p>
        {member.stamps} of {member.needed} stamps. This order adds one when it is paid, if it
        reaches the minimum.
      </p>
      {full && !paid && (
        <>
          <p>
            Card is full. Free item choices: <strong>{member.rewards.join(", ")}</strong>.
          </p>
          {eligible.length === 0 ? (
            <p>Add the item the customer picked to the order, save it, then open this again.</p>
          ) : (
            eligible.map((item) => (
              <Button
                key={item.lineId}
                className="h-auto min-h-11 w-full whitespace-normal"
                disabled={unsaved || redeem.isPending}
                onClick={() =>
                  void redeem
                    .mutateAsync({ orderId, memberId: member.id, lineId: item.lineId })
                    .then(() => toast.success(`${item.name} is now free.`))
                    .catch(failed)
                }
              >
                Make {item.name} free ({pesoExact(item.price)})
              </Button>
            ))
          )}
          {unsaved && (
            <p className="text-sm text-muted-foreground">
              Send or save the new items first, then redeem.
            </p>
          )}
        </>
      )}
      {rewardUsed && <p className="text-sm">A free item was used on this order.</p>}
      <FormError message={problem} />
      {!paid && (
        <Button
          variant="ghost"
          className="h-11"
          disabled={attach.isPending}
          onClick={() => void attach.mutateAsync({ orderId, memberId: null }).catch(failed)}
        >
          Remove card from this order
        </Button>
      )}
    </div>
  );
}
