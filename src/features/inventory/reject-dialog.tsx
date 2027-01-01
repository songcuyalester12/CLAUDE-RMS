import { useState } from "react";

import { FormDialog } from "@/components/shared/form-dialog";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";

interface RejectDialogProps {
  title: string;
  disabled: boolean;
  onReject: (note: string) => void;
}

export function RejectDialog({ title, disabled, onReject }: RejectDialogProps) {
  return (
    <FormDialog
      title={title}
      description="Stock stays as it is."
      trigger={
        <Button
          variant="outline"
          className="h-11 bg-card text-destructive hover:text-destructive"
          disabled={disabled}
        >
          Reject
        </Button>
      }
    >
      {(close) => (
        <RejectForm
          onSubmit={(note) => {
            onReject(note);
            close();
          }}
        />
      )}
    </FormDialog>
  );
}

function RejectForm({ onSubmit }: { onSubmit: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(note);
      }}
    >
      <TextAreaField
        label="Why is it rejected?"
        required
        minLength={3}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <Button type="submit" variant="destructive" className="h-11 w-full">
        Reject
      </Button>
    </form>
  );
}
