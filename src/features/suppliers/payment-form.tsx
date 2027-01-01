import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { useRecordAction } from "@/lib/database";
import { formatDay } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { billsQuery, requestPayment, rulesQuery, type Bill } from "./suppliers-service";

/** Prepares one payment for a bill, and for other open bills of the same supplier and branch. */
export function PaymentForm({ bill, onSaved }: { bill: Bill; onSaved: (message: string) => void }) {
  const { access } = useAccess();
  const { restaurantOf } = useBranches();
  const { data: bills = [bill] } = useQuery(billsQuery(bill.supplierId));
  const { data: rules = [] } = useQuery(rulesQuery);
  const save = useRecordAction(requestPayment);
  const [id] = useState(() => crypto.randomUUID());
  const [amounts, setAmounts] = useState<Record<string, string>>({
    [bill.id]: String(bill.payable),
  });
  const [methodId, setMethodId] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const open = bills
    .filter((item) => item.branchId === bill.branchId && item.payable > 0)
    .sort((a, b) => Number(b.id === bill.id) - Number(a.id === bill.id));
  const methods =
    rules.find((rule) => rule.restaurantId === restaurantOf(bill.branchId))?.methods ?? [];
  const chosen = open
    .map((item) => ({ receiptId: item.id, amount: Number(amounts[item.id] ?? 0) }))
    .filter((item) => item.amount > 0);
  const total = chosen.reduce((sum, item) => sum + item.amount, 0);

  function submit() {
    setProblem(null);
    if (chosen.length === 0) return setProblem("Enter an amount.");
    if (!methodId) return setProblem("Choose how it is paid.");
    save
      .mutateAsync({
        id,
        branchId: bill.branchId,
        supplierId: bill.supplierId,
        methodId,
        note,
        bills: chosen,
      })
      .then((outcome) =>
        onSaved(
          outcome.status === "approved"
            ? `${outcome.reference} is approved. Record it as paid on the Payments page once the money is sent.`
            : `${outcome.reference} was sent for approval. Do not pay before it is approved.`,
        ),
      )
      .catch((error: Error) => setProblem(error.message));
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {open.map((item) => (
        <FormField
          key={item.id}
          label={`${item.documentNo}, due ${formatDay(item.dueDate)} (₱)`}
          hint={`Still to pay: ${pesoExact(item.payable)}`}
          type="number"
          inputMode="decimal"
          min={0}
          max={item.payable}
          step={0.01}
          value={amounts[item.id] ?? ""}
          onChange={(event) => setAmounts({ ...amounts, [item.id]: event.target.value })}
        />
      ))}
      <SelectField
        label="Payment method"
        value={methodId}
        onChange={setMethodId}
        placeholder="Choose how it is paid"
        options={methods
          .filter((method) => method.isActive)
          .map((method) => ({ value: method.id, label: method.name }))}
      />
      <TextAreaField
        label="Note (optional)"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <p className="flex items-baseline justify-between border-t pt-4">
        <span>Payment total</span>
        <strong className="text-xl font-semibold tabular-nums">{pesoExact(total)}</strong>
      </p>
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending
          ? "Saving…"
          : access.role === "owner"
            ? "Approve this payment"
            : "Send for approval"}
      </Button>
    </form>
  );
}
