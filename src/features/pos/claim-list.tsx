/** Loyalty free items waiting for the cashier. Accepting one also sends it to the kitchen. */
import { useState } from "react";
import { toast } from "sonner";

import { FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { formatDateTime } from "@/lib/dates";
import { chosenOptions } from "./dish-options";
import { OptionButtons } from "./option-buttons";
import {
  acceptClaim,
  orderPlace,
  rejectClaim,
  type Claim,
  type OrderType,
  type SellableSize,
} from "./pos-service";

interface OpenOrder {
  id: string;
  reference: string;
  orderType: OrderType;
  tableNo: string | null;
  customerName?: string | null;
}

export function ClaimList({
  claims,
  orders,
  onAccepted,
  menu,
}: {
  menu: readonly SellableSize[];
  claims: readonly Claim[];
  orders: readonly OpenOrder[];
  onAccepted: (orderId: string) => void;
}) {
  return (
    <ul className="space-y-3">
      {claims.map((claim) => (
        <ClaimCard
          key={claim.id}
          claim={claim}
          groups={menu.find((dish) => dish.sizeId === claim.sizeId)?.options ?? []}
          orders={orders}
          onAccepted={onAccepted}
        />
      ))}
    </ul>
  );
}

function ClaimCard({
  claim,
  orders,
  onAccepted,
  groups,
}: {
  groups: SellableSize["options"];
  claim: Claim;
  orders: readonly OpenOrder[];
  onAccepted: (orderId: string) => void;
}) {
  const accept = useRecordAction(acceptClaim);
  const reject = useRecordAction(rejectClaim);
  const failed = (error: Error) => toast.error(error.message);
  // Kept between tries, so a second tap cannot make a second order.
  const [newId] = useState(() => crypto.randomUUID());
  const [target, setTarget] = useState("takeout");
  const [table, setTable] = useState("");
  const [options, setOptions] = useState<string[]>([]);
  const chosen = orders.find((order) => order.id === target);
  const busy = accept.isPending || reject.isPending;

  function send() {
    const orderId = chosen?.id ?? newId;
    void accept
      .mutateAsync({
        id: claim.id,
        orderId,
        options,
        orderType: chosen?.orderType ?? (target === "dine_in" ? "dine_in" : "takeout"),
        tableNo: chosen ? chosen.tableNo : target === "dine_in" ? table.trim() : null,
      })
      .then(() => onAccepted(orderId))
      .catch(failed);
  }

  return (
    <li className="space-y-3 rounded-lg border bg-card p-4">
      <div>
        <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
          <span className="rounded bg-success px-2 text-sm text-white">FREE</span>
          {claim.item}
        </h2>
        <p className="text-sm text-muted-foreground">
          Loyalty card of {claim.member}, {formatDateTime(claim.at)}
        </p>
      </div>
      <OptionButtons groups={groups} chosen={options} onChange={setOptions} />
      <SelectField
        label="Add to"
        value={target}
        options={[
          { value: "takeout", label: "New take-out order" },
          { value: "dine_in", label: "New dine-in order" },
          ...orders.map((order) => ({
            value: order.id,
            label: `${orderPlace(order)} (${order.reference})`,
          })),
        ]}
        onChange={setTarget}
      />
      {target === "dine_in" && (
        <FormField label="Table" value={table} onChange={(event) => setTable(event.target.value)} />
      )}
      <p className="text-sm">Check the customer is here. Accepting sends it to the kitchen.</p>
      <div className="flex gap-2">
        <Button
          className="h-11 flex-1"
          disabled={
            busy ||
            (target === "dine_in" && !table.trim()) ||
            !chosenOptions(groups, options).complete
          }
          onClick={send}
        >
          Accept
        </Button>
        <Button
          variant="outline"
          className="h-11"
          disabled={busy}
          onClick={() => void reject.mutateAsync(claim.id).catch(failed)}
        >
          Reject
        </Button>
      </div>
    </li>
  );
}
