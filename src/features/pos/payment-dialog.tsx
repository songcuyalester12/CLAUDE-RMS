import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useRecordAction } from "@/lib/database";
import { pesoExact } from "@/lib/format";
import { payOrder, quoteQuery, type Cardholder, type Order } from "./pos-service";

export function PaymentDialog({
  order,
  open,
  onClose,
}: {
  order: Order;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <FormDialog title={`Payment for ${order.reference}`} open={open} onClose={onClose}>
      {(close) => <PaymentForm order={order} close={close} />}
    </FormDialog>
  );
}

const complete = (holder: Cardholder) =>
  holder.name.trim().length >= 2 && holder.idNumber.trim().length >= 3 && holder.lineIds.length > 0;

function PaymentForm({ order, close }: { order: Order; close: () => void }) {
  const pay = useRecordAction(payOrder);
  const lines = order.lines.filter((line) => !line.cancelled);
  const [holders, setHolders] = useState<Cardholder[]>([]);
  const [method, setMethod] = useState<"cash" | "gcash">("cash");
  const [received, setReceived] = useState("");
  const [reference, setReference] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  // An unfinished cardholder blocks payment, so a discount is never dropped without notice.
  const unfinished = !holders.every(complete);
  const quote = useQuery(
    quoteQuery(
      order.id,
      lines.map((line) => line.id),
      holders.filter(complete),
    ),
  );

  if (pay.data) {
    return (
      <div className="space-y-4">
        <p className="text-lg font-semibold">Paid {pesoExact(pay.data.total)}</p>
        {pay.data.change > 0 && (
          <p className="text-2xl font-semibold">Change {pesoExact(pay.data.change)}</p>
        )}
        <Button className="h-11 w-full" onClick={close}>
          Done
        </Button>
      </div>
    );
  }

  const total = quote.data?.total;
  const change = total === undefined ? null : Number(received) - total;
  const update = (index: number, next: Partial<Cardholder>) =>
    setHolders(holders.map((holder, i) => (i === index ? { ...holder, ...next } : holder)));

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(null);
        if (total === undefined) return;
        pay
          .mutateAsync({
            id: order.id,
            method,
            received: method === "cash" ? Number(received) : null,
            reference: method === "gcash" ? reference : null,
            cardholders: holders,
            expectedTotal: total,
          })
          .catch((error: Error) => {
            setProblem(error.message);
            void quote.refetch();
          });
      }}
    >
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
                {quote.data?.lines.some((q) => q.id === line.id && q.applied === "promo") &&
                  holder.lineIds.includes(line.id) &&
                  " (promo price is lower, so it is used)"}
              </label>
            );
          })}
          <Button
            type="button"
            variant="ghost"
            className="h-11"
            onClick={() => setHolders(holders.filter((_, i) => i !== index))}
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
          setHolders([...holders, { name: "", idNumber: "", kind: "senior", lineIds: [] }])
        }
      >
        Add senior citizen or PWD card
      </Button>

      {quote.data && (
        <dl className="grid grid-cols-2 gap-y-1 tabular-nums">
          <dt>Before discount</dt>
          <dd className="text-right">{pesoExact(quote.data.subtotal)}</dd>
          <dt>Discount</dt>
          <dd className="text-right">{pesoExact(-quote.data.discount)}</dd>
          {quote.data.vat > 0 && (
            <>
              <dt className="text-muted-foreground">VAT included</dt>
              <dd className="text-right text-muted-foreground">{pesoExact(quote.data.vat)}</dd>
            </>
          )}
          <dt className="text-lg font-semibold">To pay</dt>
          <dd className="text-right text-lg font-semibold">{pesoExact(quote.data.total)}</dd>
        </dl>
      )}

      <div className="flex gap-2">
        {(["cash", "gcash"] as const).map((option) => (
          <Button
            key={option}
            type="button"
            variant={method === option ? "default" : "outline"}
            className="h-11 flex-1"
            aria-pressed={method === option}
            onClick={() => setMethod(option)}
          >
            {option === "cash" ? "Cash" : "GCash"}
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
          required
          value={received}
          onChange={(event) => setReceived(event.target.value)}
          {...(received &&
            change !== null &&
            change >= 0 && { hint: `Change ${pesoExact(change)}` })}
        />
      ) : (
        <FormField
          label="GCash reference number"
          required
          value={reference}
          onChange={(event) => setReference(event.target.value)}
        />
      )}
      {unfinished && (
        <p className="text-sm font-medium text-warning">
          Finish the card: name, ID number and at least one dish.
        </p>
      )}
      <FormError message={problem ?? quote.error?.message ?? null} />
      <Button
        type="submit"
        className="h-11 w-full"
        disabled={pay.isPending || unfinished || quote.isFetching || total === undefined}
      >
        {pay.isPending ? "Saving…" : "Confirm payment"}
      </Button>
    </form>
  );
}
