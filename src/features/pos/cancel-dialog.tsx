import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError } from "@/components/shared/form-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useRecordAction } from "@/lib/database";
import type { Serving } from "./group-lines";
import { requestCancel } from "./pos-service";

/** Dishes already sent to the kitchen need a reason and a manager's approval. */
export function CancelDialog({
  orderId,
  lines,
  paid,
}: {
  orderId: string;
  lines: readonly Serving[];
  paid: boolean;
}) {
  return (
    <FormDialog
      title={paid ? "Refund dishes" : "Cancel dishes"}
      description="A manager has to approve this."
      trigger={
        <Button variant="ghost" className="h-11 w-full text-destructive hover:text-destructive">
          {paid ? "Refund dishes" : "Cancel sent dishes"}
        </Button>
      }
    >
      {(close) => <CancelForm orderId={orderId} lines={lines} close={close} />}
    </FormDialog>
  );
}

function CancelForm({
  orderId,
  lines,
  close,
}: {
  orderId: string;
  lines: readonly Serving[];
  close: () => void;
}) {
  const request = useRecordAction(requestCancel);
  const [id] = useState(() => crypto.randomUUID());
  const [picked, setPicked] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (picked.length === 0) return setProblem("Choose at least one dish.");
        request
          .mutateAsync({ id, orderId, lineIds: picked, reason })
          .then(() => {
            toast.success("Sent to the manager for approval.");
            close();
          })
          .catch((error: Error) => setProblem(error.message));
      }}
    >
      <ul>
        {lines.map((line) => (
          <li key={line.id}>
            <label className="flex min-h-11 items-center gap-3">
              <Checkbox
                checked={picked.includes(line.id)}
                onCheckedChange={(checked) =>
                  setPicked(
                    checked === true ? [...picked, line.id] : picked.filter((x) => x !== line.id),
                  )
                }
              />
              {line.name}
            </label>
          </li>
        ))}
      </ul>
      <TextAreaField
        label="Why?"
        required
        minLength={3}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <FormError message={problem} />
      <Button
        type="submit"
        variant="destructive"
        className="h-11 w-full"
        disabled={request.isPending}
      >
        {request.isPending ? "Sending…" : "Ask to cancel"}
      </Button>
    </form>
  );
}
