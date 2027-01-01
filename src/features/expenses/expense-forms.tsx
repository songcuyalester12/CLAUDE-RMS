import { useState } from "react";
import { toast } from "sonner";

import { DocumentField } from "@/components/shared/document-field";
import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { manilaToday } from "@/lib/dates";
import {
  cancelExpense,
  categories,
  methods,
  saveExpense,
  type Category,
  type Method,
} from "./expense-service";

export function ExpenseForm({ branchId, close }: { branchId: string; close: () => void }) {
  const save = useRecordAction(saveExpense);
  // Kept while the form is open, so pressing Save twice records it once.
  const [id] = useState(() => crypto.randomUUID());
  const [spentOn, setSpentOn] = useState(() => manilaToday());
  const [category, setCategory] = useState<Category | "">("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Method | "">("cash");
  const [note, setNote] = useState("");
  const [receipt, setReceipt] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  function submit() {
    setProblem(null);
    if (!category) return setProblem("Choose the type of expense.");
    if (!method) return setProblem("Choose how it was paid.");
    save
      .mutateAsync({
        id,
        branchId,
        spentOn,
        category,
        amount: Number(amount),
        method,
        note,
        receipt,
      })
      .then(() => {
        toast.success("Expense saved.");
        close();
      })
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
      <FormField
        label="Date"
        type="date"
        required
        max={manilaToday()}
        value={spentOn}
        onChange={(event) => setSpentOn(event.target.value)}
      />
      <SelectField label="Type" value={category} onChange={setCategory} options={categories} />
      <FormField
        label="Amount (₱)"
        type="number"
        inputMode="decimal"
        required
        min={0.01}
        step={0.01}
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
      />
      <SelectField label="Paid by" value={method} onChange={setMethod} options={methods} />
      <FormField
        label="Note"
        required
        minLength={3}
        maxLength={200}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <DocumentField label="Receipt photo (optional)" file={receipt} onChange={setReceipt} />
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        Save expense
      </Button>
    </form>
  );
}

export function CancelExpenseForm({ id, close }: { id: string; close: () => void }) {
  const cancel = useRecordAction(cancelExpense);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        cancel
          .mutateAsync({ id, reason })
          .then(() => {
            toast.success("Expense cancelled.");
            close();
          })
          .catch((error: Error) => setProblem(error.message));
      }}
    >
      <FormField
        label="Why is it cancelled?"
        required
        minLength={3}
        maxLength={200}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={cancel.isPending}>
        Cancel expense
      </Button>
    </form>
  );
}
