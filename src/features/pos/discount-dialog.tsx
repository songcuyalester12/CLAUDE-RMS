import { useState } from "react";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { setDiscount } from "./pos-service";

/** A manager's own discount on one bill. 100% makes it complimentary. */
export function DiscountDialog({ orderId, current }: { orderId: string; current: number }) {
  return (
    <FormDialog
      title="Manager discount"
      description="A dish never gets two discounts. It takes whichever is lowest. Enter 0 to remove."
      trigger={
        <Button variant="outline" className="h-11 w-full bg-card">
          {current > 0 ? `Manager discount: ${current}%` : "Manager discount"}
        </Button>
      }
    >
      {(close) => <DiscountForm orderId={orderId} current={current} close={close} />}
    </FormDialog>
  );
}

function DiscountForm({
  orderId,
  current,
  close,
}: {
  orderId: string;
  current: number;
  close: () => void;
}) {
  const save = useRecordAction(setDiscount);
  const [pct, setPct] = useState(String(current || ""));
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(null);
        save
          .mutateAsync({ id: orderId, pct: Number(pct), reason })
          .then(close)
          .catch((error: Error) => setProblem(error.message));
      }}
    >
      <FormField
        label="Discount (%)"
        type="number"
        inputMode="decimal"
        min={0}
        max={100}
        step={1}
        required
        value={pct}
        onChange={(event) => setPct(event.target.value)}
      />
      <TextAreaField
        label="Why?"
        required={Number(pct) > 0}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        Save discount
      </Button>
    </form>
  );
}
