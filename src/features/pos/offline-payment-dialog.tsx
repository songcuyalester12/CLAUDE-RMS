import { useState } from "react";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { usePrinter } from "@/features/printing/printer";
import { pesoExact } from "@/lib/format";
import { CardholderFields, complete } from "./cardholder-fields";
import type { Serving } from "./group-lines";
import { priceSale } from "./offline-price";
import { keepSale } from "./keep-sale";
import { toOrder, type OfflineSetup } from "./offline-sale";
import type { Sale } from "./outbox";
import { usePayWays } from "./pay-ways";
import { methodName } from "./payments";
import type { Cardholder } from "./pos-service";
import { PrintButtons } from "./print-buttons";

export interface OfflineDetails {
  branchId: string;
  orderType: "dine_in" | "takeout";
  tableNo: string;
  note: string;
  lines: Serving[];
  combos: ReadonlySet<string>;
  setup: OfflineSetup;
  method: "cash" | "gcash";
}

/** Payment without internet. The sale stays on the tablet until it can be uploaded. */
export function OfflinePaymentDialog({
  open,
  onClose,
  onSaved,
  details,
  paid,
}: {
  open: boolean;
  onClose: () => void;
  /** Called once the sale is kept, so the screen can clear. */
  onSaved: () => void;
  details: OfflineDetails | null;
  /** A sale already taken with one tap; only its result is shown. */
  paid: Sale | null;
}) {
  return (
    <FormDialog title="Payment without internet" open={open} onClose={onClose}>
      {(close) =>
        paid ? (
          <Done sale={paid} close={close} />
        ) : (
          details && <Form details={details} close={close} onSaved={onSaved} />
        )
      }
    </FormDialog>
  );
}

function Done({ sale, close }: { sale: Sale; close: () => void }) {
  const change = sale.received === null ? 0 : sale.received - sale.total;
  return (
    <div className="space-y-4">
      <p className="text-lg font-semibold">
        {sale.ref}: paid {pesoExact(sale.total)}
      </p>
      {change > 0 && <p className="text-2xl font-semibold">Change {pesoExact(change)}</p>}
      <p className="text-sm">
        Saved on this tablet. It uploads by itself when the internet is back. The kitchen gets this
        order only on paper.
      </p>
      <PrintButtons
        order={toOrder(sale)}
        unsaved={false}
        save={() => Promise.resolve()}
        note={sale.note}
        canPrice
      />
      <Button className="h-11 w-full" onClick={close}>
        Done
      </Button>
    </div>
  );
}

function Form({
  details,
  close,
  onSaved,
}: {
  details: OfflineDetails;
  close: () => void;
  onSaved: () => void;
}) {
  // The screen clears once the sale is kept, so what is being paid is held here.
  const [order] = useState(details);
  const printer = usePrinter();
  const { access } = useAccess();
  const ways = usePayWays(order.branchId);
  const [holders, setHolders] = useState<Cardholder[]>([]);
  const [method, setMethod] = useState(order.method);
  const [received, setReceived] = useState("");
  const [reference, setReference] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [sale, setSale] = useState<Sale | null>(null);

  if (sale) return <Done sale={sale} close={close} />;

  const priced = priceSale(
    order.lines.map((line) => ({
      id: line.id,
      price: line.price,
      regularPrice: line.regularPrice,
      isCombo: order.combos.has(line.sizeId),
      discounted: holders.filter(complete).some((holder) => holder.lineIds.includes(line.id)),
    })),
    order.setup,
    order.orderType,
  );
  const change = Number(received) - priced.total;

  function pay() {
    setProblem(null);
    if (!holders.every(complete)) {
      return setProblem("Finish the senior or PWD card, or remove it.");
    }
    try {
      setSale(
        keepSale(
          {
            ...order,
            holders,
            method,
            received: Number(received),
            reference,
            at: new Date(),
          },
          printer,
          { name: access.branches[0]?.restaurantName ?? "", cashier: access.fullName },
        ),
      );
      onSaved();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Please try again.");
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        pay();
      }}
    >
      <CardholderFields
        holders={holders}
        lines={order.lines}
        isPromo={(id) => priced.lines.some((line) => line.id === id && line.applied === "promo")}
        onChange={setHolders}
      />
      <dl className="grid grid-cols-2 gap-y-1 tabular-nums">
        <dt>Before discount</dt>
        <dd className="text-right">{pesoExact(priced.subtotal)}</dd>
        <dt>Discount</dt>
        <dd className="text-right">{pesoExact(-priced.discount)}</dd>
        {priced.service > 0 && (
          <>
            <dt>Service charge</dt>
            <dd className="text-right">{pesoExact(priced.service)}</dd>
          </>
        )}
        <dt className="text-lg font-semibold">To pay</dt>
        <dd className="text-right text-lg font-semibold">{pesoExact(priced.total)}</dd>
      </dl>
      <div className="flex gap-2">
        {(["cash", "gcash"] as const)
          .filter((option) => ways.some((way) => way.method === option && way.enabled))
          .map((option) => (
            <Button
              key={option}
              type="button"
              variant={method === option ? "default" : "outline"}
              className="h-11 flex-1"
              aria-pressed={method === option}
              onClick={() => setMethod(option)}
            >
              {methodName(option)}
            </Button>
          ))}
      </div>
      {method === "cash" ? (
        <FormField
          label="Cash received (₱)"
          type="number"
          inputMode="decimal"
          step={0.01}
          min={0}
          required={priced.total > 0}
          value={received}
          onChange={(event) => setReceived(event.target.value)}
          {...(received && change >= 0 && { hint: `Change ${pesoExact(change)}` })}
        />
      ) : (
        <FormField
          label="GCash reference number"
          required
          value={reference}
          onChange={(event) => setReference(event.target.value)}
        />
      )}
      <FormError message={problem} />
      <Button type="submit" className="h-12 w-full text-lg font-bold">
        Confirm payment
      </Button>
    </form>
  );
}
