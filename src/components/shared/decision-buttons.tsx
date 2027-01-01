import type { UseMutationResult } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { FormDialog } from "./form-dialog";
import { FormError } from "./form-field";
import { TextAreaField } from "./text-area-field";

interface ReasonDialogProps {
  trigger: ReactNode;
  title: string;
  description?: string;
  label?: string;
  confirmLabel: string;
  /** Saves it. The dialog stays open and shows the problem when this fails. */
  onConfirm: (reason: string) => Promise<unknown>;
}

/** Asks why before something is rejected, cancelled or reversed. */
export function ReasonDialog({
  trigger,
  title,
  description,
  label = "Reason",
  confirmLabel,
  onConfirm,
}: ReasonDialogProps) {
  return (
    <FormDialog title={title} trigger={trigger} {...(description && { description })}>
      {(close) => (
        <ReasonForm label={label} confirmLabel={confirmLabel} onConfirm={onConfirm} close={close} />
      )}
    </FormDialog>
  );
}

function ReasonForm({
  label,
  confirmLabel,
  onConfirm,
  close,
}: Pick<ReasonDialogProps, "confirmLabel" | "onConfirm"> & { label: string; close: () => void }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    setSaving(true);
    setProblem(null);
    try {
      await onConfirm(reason);
      close();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Please try again.");
      setSaving(false);
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <TextAreaField
        label={label}
        required
        minLength={3}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <FormError message={problem} />
      <Button type="submit" variant="destructive" className="h-11 w-full" disabled={saving}>
        {saving ? "Saving…" : confirmLabel}
      </Button>
    </form>
  );
}

interface DecisionButtonsProps {
  id: string;
  reference: string;
  review: UseMutationResult<unknown, Error, { id: string; approve: boolean; note: string }>;
  /** What happens when it is rejected. */
  rejectNote: string;
}

/** Approve, or reject with a reason. Shown only to people the database lets decide. */
export function DecisionButtons({ id, reference, review, rejectNote }: DecisionButtonsProps) {
  return (
    <>
      <Button
        className="h-11"
        disabled={review.isPending}
        aria-label={`Approve ${reference}`}
        onClick={() =>
          void review
            .mutateAsync({ id, approve: true, note: "" })
            .then(() => toast.success(`${reference} was approved.`))
            .catch((error: Error) => toast.error(error.message))
        }
      >
        Approve
      </Button>
      <ReasonDialog
        title={`Reject ${reference}?`}
        description={rejectNote}
        label="Why is it rejected?"
        confirmLabel="Reject"
        trigger={
          <Button
            variant="outline"
            className="h-11 bg-card text-destructive hover:text-destructive"
            disabled={review.isPending}
            aria-label={`Reject ${reference}`}
          >
            Reject
          </Button>
        }
        onConfirm={async (note) => {
          await review.mutateAsync({ id, approve: false, note });
          toast.success(`${reference} was rejected.`);
        }}
      />
    </>
  );
}
