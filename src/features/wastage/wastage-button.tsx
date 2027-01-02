/** Records food that has to be thrown away. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { DocumentField } from "@/components/shared/document-field";
import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import {
  emptyRow,
  ItemRows,
  rowLines,
  rowsComplete,
  type Row,
} from "@/features/staff-meal/item-rows";
import { useRecordAction } from "@/lib/database";
import {
  optionsQuery,
  reasons,
  recordWastage,
  type Reason,
  type WastageOptions,
} from "./wastage-service";

export function WastageButton({ branchId }: { branchId: string }) {
  return (
    <FormDialog
      title="Record wastage"
      description="Food that was thrown away. It leaves the stock."
      trigger={
        <Button variant="outline" className="h-11 bg-card">
          Record wastage
        </Button>
      }
    >
      {(close) => <Loader branchId={branchId} close={close} />}
    </FormDialog>
  );
}

function Loader({ branchId, close }: { branchId: string; close: () => void }) {
  const options = useQuery(optionsQuery(branchId));
  if (!options.data) {
    return <p className="text-muted-foreground">{options.error?.message ?? "Loading…"}</p>;
  }
  return <WastageForm branchId={branchId} options={options.data} close={close} />;
}

function WastageForm({
  branchId,
  options,
  close,
}: {
  branchId: string;
  options: WastageOptions;
  close: () => void;
}) {
  const record = useRecordAction(recordWastage);
  // One id for this form, so a second tap records it once.
  const [id] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<"menu" | "ingredients">("ingredients");
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [reason, setReason] = useState<Reason | "">("");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(null);
        if (reason === "") return;
        record
          .mutateAsync({ id, branchId, kind, reason, note, lines: rowLines(kind, rows), photo })
          .then(() => {
            toast.success("Wastage saved.");
            close();
          })
          .catch((error: Error) => setProblem(error.message));
      }}
    >
      <div className="grid grid-cols-2 gap-1">
        {(
          [
            ["ingredients", "Ingredients"],
            ["menu", "Cooked dish"],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            type="button"
            variant={kind === value ? "default" : "outline"}
            className="h-11"
            aria-pressed={kind === value}
            onClick={() => {
              setKind(value);
              setRows([emptyRow()]);
              setProblem(null);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <SelectField label="Why?" value={reason} options={reasons} onChange={setReason} />
      {reason === "returned" && (
        <p className="text-sm text-warning">
          The returned dish already left the stock when it was sold. Record only food used to cook a
          replacement.
        </p>
      )}
      <ItemRows kind={kind} rows={rows} setRows={setRows} options={options} />
      <FormField
        label={reason === "other" ? "What happened?" : "Note (optional)"}
        required={reason === "other"}
        {...(reason === "other" && { minLength: 3 })}
        maxLength={200}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <DocumentField label="Photo (optional)" file={photo} onChange={setPhoto} />
      <FormError message={problem} />
      <Button
        type="submit"
        className="h-11 w-full"
        disabled={record.isPending || reason === "" || !rowsComplete(kind, rows)}
      >
        {record.isPending ? "Saving…" : "Save wastage"}
      </Button>
    </form>
  );
}
