import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useRecordAction } from "@/lib/database";
import { pesoExact } from "@/lib/format";
import { methodName, methods, splitEqually, type Method } from "./payments";
import { payOrder, quoteQuery, type Cardholder, type Order } from "./pos-service";

export function PaymentDialog({
  order,
  open,
  onClose,
  method,
}: {
  order: Order;
  open: boolean;
  onClose: () => void;
  /** Chosen on the order panel before opening. */
  method?: Method | undefined;
}) {
  return (
    <FormDialog title={`Payment for ${order.reference}`} open={open} onClose={onClose}>
      {(close) => <PaymentForm order={order} close={close} method={method} />}
    </FormDialog>
  );
}

interface Part {
  key: string;
  method: Method;
  amount: string;
  received: string;
  reference: string;
}
const newPart = (amount = "", method: Method = "cash"): Part => ({
  key: crypto.randomUUID(),
  method,
  amount,
  received: "",
  reference: "",
});

function PartFields({
  part,
  number,
  due,
  onChange,
  onRemove,
}: {
  part: Part;
  /** Null when the bill is not split. */
  number: number | null;
  due: number;
  onChange: (next: Partial<Part>) => void;
  onRemove: () => void;
}) {
  const change = Number(part.received) - due;
  const body = (
    <>
      {number !== null && (
        <FormField
          label="Amount (₱)"
          type="number"
          inputMode="decimal"
          step={0.01}
          min={0}
          required
          value={part.amount}
          onChange={(event) => onChange({ amount: event.target.value })}
        />
      )}
      <div className="flex flex-wrap gap-2">
        {methods.map((option) => (
          <Button
            key={option}
            type="button"
            variant={part.method === option ? "default" : "outline"}
            className="h-11 flex-1"
            aria-pressed={part.method === option}
            onClick={() => onChange({ method: option })}
          >
            {methodName[option]}
          </Button>
        ))}
      </div>
      {part.method === "cash" ? (
        <FormField
          label="Cash received (₱)"
          type="number"
          inputMode="decimal"
          step={0.01}
          min={0}
          // A bill that is all free items needs no money typed in.
          required={due > 0}
          value={part.received}
          onChange={(event) => onChange({ received: event.target.value })}
          {...(part.received && change >= 0 && { hint: `Change ${pesoExact(change)}` })}
        />
      ) : (
        <FormField
          label={
            part.method === "card"
              ? "Card approval number"
              : `${methodName[part.method]} reference number`
          }
          required
          value={part.reference}
          onChange={(event) => onChange({ reference: event.target.value })}
        />
      )}
    </>
  );
  if (number === null) return <div className="space-y-3">{body}</div>;
  return (
    <fieldset className="space-y-3 rounded-lg border p-3">
      <legend className="px-1 font-medium">Payment {number}</legend>
      {body}
      <Button type="button" variant="ghost" className="h-11" onClick={onRemove}>
        Remove this payment
      </Button>
    </fieldset>
  );
}

const complete = (holder: Cardholder) =>
  holder.name.trim().length >= 2 && holder.idNumber.trim().length >= 3 && holder.lineIds.length > 0;

function PaymentForm({
  order,
  close,
  method,
}: {
  order: Order;
  close: () => void;
  method?: Method | undefined;
}) {
  const pay = useRecordAction(payOrder);
  const lines = order.lines.filter((line) => !line.cancelled);
  const [holders, setHolders] = useState<Cardholder[]>([]);
  // One part is a normal payment; more parts share the bill. An empty amount means the whole total.
  const [parts, setParts] = useState<Part[]>([newPart("", method)]);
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
  const amountOf = (part: Part) => (parts.length === 1 ? (total ?? 0) : Number(part.amount));
  const left =
    total === undefined ? 0 : total - parts.reduce((sum, part) => sum + amountOf(part), 0);
  const setPart = (index: number, next: Partial<Part>) =>
    setParts(parts.map((part, i) => (i === index ? { ...part, ...next } : part)));
  const shareBetween = (people: number) => {
    if (total === undefined) return;
    setParts(splitEqually(total, people).map((amount) => newPart(String(amount))));
  };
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
            parts: parts.map((part) => ({
              method: part.method,
              amount: amountOf(part),
              received: part.method === "cash" ? Number(part.received) : null,
              reference: part.method === "cash" ? null : part.reference,
            })),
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
          {quote.data.service > 0 && (
            <>
              <dt>Service charge</dt>
              <dd className="text-right">{pesoExact(quote.data.service)}</dd>
            </>
          )}
          <dt className="text-lg font-semibold">To pay</dt>
          <dd className="text-right text-lg font-semibold">{pesoExact(quote.data.total)}</dd>
        </dl>
      )}

      {parts.map((part, index) => (
        <PartFields
          key={part.key}
          part={part}
          number={parts.length > 1 ? index + 1 : null}
          due={amountOf(part)}
          onChange={(next) => setPart(index, next)}
          onRemove={() => setParts(parts.filter((_, i) => i !== index))}
        />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Split equally:</span>
        {[2, 3, 4, 5].map((people) => (
          <Button
            key={people}
            type="button"
            variant="outline"
            className="h-11 bg-card"
            disabled={total === undefined}
            onClick={() => shareBetween(people)}
          >
            {people}
          </Button>
        ))}
        <Button
          type="button"
          variant="outline"
          className="h-11 bg-card"
          onClick={() =>
            setParts(
              parts.length === 1
                ? [newPart(), newPart()]
                : [...parts, newPart(left > 0 ? left.toFixed(2) : "")],
            )
          }
        >
          Add another payment
        </Button>
      </div>
      {parts.length > 1 && Math.abs(left) >= 0.005 && (
        <p className="text-sm font-medium text-warning">
          {left > 0 ? `${pesoExact(left)} still to assign.` : `${pesoExact(-left)} too much.`}
        </p>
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
        disabled={
          pay.isPending ||
          unfinished ||
          quote.isFetching ||
          total === undefined ||
          Math.abs(left) >= 0.005
        }
      >
        {pay.isPending ? "Saving…" : "Confirm payment"}
      </Button>
    </form>
  );
}
