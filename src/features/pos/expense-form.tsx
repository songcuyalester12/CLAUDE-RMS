import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { categories, type Category } from "@/features/expenses/expense-service";
import { useRecordAction } from "@/lib/database";
import { addCashOut } from "./pos-service";

/** Money taken from the drawer to buy something. */
export function CashExpenseForm({ shiftId, onSaved }: { shiftId: string; onSaved?: () => void }) {
  const save = useRecordAction(addCashOut);
  // A new id after each one, so that a tap sent twice takes the money out once.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<Category>("supplies");
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setProblem(null);
    try {
      await save.mutateAsync({ id, shiftId, amount: Number(amount), reason, category });
      setId(crypto.randomUUID());
      setAmount("");
      setReason("");
      toast.success("Expense recorded.");
      onSaved?.();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Please try again.");
    }
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void submit(event)}>
      <FormField
        label="Amount (₱)"
        type="number"
        inputMode="decimal"
        step={0.01}
        min={0}
        required
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
      />
      <SelectField
        label="Type"
        value={category}
        options={categories}
        onChange={(value) => setCategory(value as Category)}
      />
      <FormField
        label="What was bought?"
        required
        maxLength={120}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <p className="text-sm text-muted-foreground">Paid from the cash drawer.</p>
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save expense"}
      </Button>
    </form>
  );
}
