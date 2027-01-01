import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { DecisionButtons, ReasonDialog } from "@/components/shared/decision-buttons";
import { DocumentField, DocumentPreview } from "@/components/shared/document-field";
import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordStatus, type StatusLook } from "@/components/shared/record-status";
import { Button } from "@/components/ui/button";
import { useBranches } from "@/features/inventory/use-branches";
import { useRecordAction } from "@/lib/database";
import { formatDateTime, formatDay, manilaToday } from "@/lib/dates";
import { uploadDocument } from "@/lib/documents";
import { pesoExact } from "@/lib/format";
import {
  cancelPayment,
  completePayment,
  paymentsQuery,
  reversePayment,
  reviewPayment,
  type SupplierPayment,
} from "./suppliers-service";

const looks: Record<SupplierPayment["status"], StatusLook> = {
  pending: { label: "Waiting for approval", tone: "waiting" },
  approved: { label: "Approved, not paid yet", tone: "waiting" },
  paid: { label: "Paid", tone: "good" },
  rejected: { label: "Rejected", tone: "bad" },
  cancelled: { label: "Cancelled" },
  reversed: { label: "Reversed", tone: "bad" },
};

export function PaymentsPage() {
  const { data: payments } = useSuspenseQuery(paymentsQuery);
  const open = payments.filter((item) => item.status === "pending" || item.status === "approved");
  const done = payments.filter((item) => item.status !== "pending" && item.status !== "approved");
  return (
    <div className="max-w-5xl space-y-8">
      <PageIntro
        title="Supplier payments"
        description="To prepare a payment, choose Pay beside a bill. Money goes out only after approval."
      />
      <section aria-labelledby="open" className="space-y-3">
        <h2 id="open" className="text-lg font-semibold">
          Not paid yet
        </h2>
        {open.length === 0 ? (
          <EmptyNote>No payment is waiting.</EmptyNote>
        ) : (
          <PaymentList payments={open} />
        )}
      </section>
      {done.length > 0 && (
        <section aria-labelledby="done" className="space-y-3">
          <h2 id="done" className="text-lg font-semibold">
            Finished
          </h2>
          <PaymentList payments={done} />
        </section>
      )}
    </div>
  );
}

function PaymentList({ payments }: { payments: SupplierPayment[] }) {
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {payments.map((payment) => (
        <PaymentRow key={payment.id} payment={payment} />
      ))}
    </ul>
  );
}

function PaymentRow({ payment }: { payment: SupplierPayment }) {
  const { labelOf, options: branches } = useBranches();
  const review = useRecordAction(reviewPayment);
  const cancel = useRecordAction(cancelPayment);
  const reverse = useRecordAction(reversePayment);
  return (
    <li className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 className="font-medium">
            {payment.supplier},{" "}
            <span className="font-semibold tabular-nums">{pesoExact(payment.amount)}</span>
          </h3>
          <p className="text-sm text-muted-foreground">
            {payment.reference}. {payment.method}
            {branches.length > 1 && `. ${labelOf(payment.branchId)}`}. Prepared by{" "}
            {payment.requestedBy}, {formatDateTime(payment.requestedAt)}
          </p>
        </div>
        <RecordStatus {...looks[payment.status]} />
      </div>
      <ul className="text-sm">
        {payment.bills.map((bill) => (
          <li key={bill.receiptId}>
            Bill {bill.documentNo}: <span className="tabular-nums">{pesoExact(bill.amount)}</span>
          </li>
        ))}
      </ul>
      {payment.note && <p className="text-sm">{payment.note}</p>}
      <div className="space-y-1 text-sm text-muted-foreground">
        {payment.reviewedBy && payment.reviewedAt && (
          <p>
            {payment.status === "rejected" ? "Rejected" : "Approved"} by {payment.reviewedBy},{" "}
            {formatDateTime(payment.reviewedAt)}
            {payment.reviewNote && `. ${payment.reviewNote}`}
          </p>
        )}
        {payment.paidBy && payment.paidOn && (
          <p>
            Paid {formatDay(payment.paidOn)}, recorded by {payment.paidBy}
            {payment.paymentReference && `. Reference ${payment.paymentReference}`}
          </p>
        )}
        {payment.reversedBy && payment.reversedAt && (
          <p>
            Reversed by {payment.reversedBy}, {formatDateTime(payment.reversedAt)}.{" "}
            {payment.reversalReason}
          </p>
        )}
      </div>
      {(payment.canReview ||
        payment.canComplete ||
        payment.canCancel ||
        payment.canReverse ||
        payment.proofPath) && (
        <div className="flex flex-wrap gap-2">
          {payment.canReview && (
            <DecisionButtons
              id={payment.id}
              reference={payment.reference}
              review={review}
              rejectNote="The bill stays unpaid."
            />
          )}
          {payment.canComplete && (
            <FormDialog
              title={`Record ${payment.reference} as paid`}
              description={`${pesoExact(payment.amount)} to ${payment.supplier} by ${payment.method}`}
              trigger={
                <Button className="h-11" aria-label={`Record ${payment.reference} as paid`}>
                  Record as paid
                </Button>
              }
            >
              {(close) => <PaidForm payment={payment} close={close} />}
            </FormDialog>
          )}
          {payment.proofPath && (
            <FormDialog
              title={`Proof of ${payment.reference}`}
              trigger={
                <Button
                  variant="outline"
                  className="h-11 bg-card"
                  aria-label={`See proof of ${payment.reference}`}
                >
                  See proof
                </Button>
              }
            >
              {() => <DocumentPreview path={payment.proofPath ?? ""} label="Proof of payment" />}
            </FormDialog>
          )}
          {payment.canCancel && (
            <ReasonDialog
              title={`Cancel ${payment.reference}?`}
              description="The bill stays unpaid."
              confirmLabel="Cancel payment"
              trigger={
                <Button
                  variant="ghost"
                  className="h-11 text-destructive hover:text-destructive"
                  aria-label={`Cancel ${payment.reference}`}
                >
                  Cancel payment
                </Button>
              }
              onConfirm={async (reason) => {
                await cancel.mutateAsync({ id: payment.id, reason });
                toast.success(`${payment.reference} was cancelled.`);
              }}
            />
          )}
          {payment.canReverse && (
            <ReasonDialog
              title={`Reverse ${payment.reference}?`}
              description="Use this when the money came back or was recorded by mistake. The bill becomes unpaid again, and the original stays on record."
              confirmLabel="Reverse payment"
              trigger={
                <Button
                  variant="outline"
                  className="h-11 bg-card"
                  aria-label={`Reverse ${payment.reference}`}
                >
                  Reverse
                </Button>
              }
              onConfirm={async (reason) => {
                await reverse.mutateAsync({ id: payment.id, reason });
                toast.success(`${payment.reference} was reversed.`);
              }}
            />
          )}
        </div>
      )}
    </li>
  );
}

function PaidForm({ payment, close }: { payment: SupplierPayment; close: () => void }) {
  const complete = useRecordAction(completePayment);
  const [paidOn, setPaidOn] = useState(() => manilaToday());
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    setSaving(true);
    setProblem(null);
    try {
      const proofPath = file ? await uploadDocument(payment.branchId, file) : null;
      await complete.mutateAsync({ id: payment.id, paidOn, reference, proofPath });
      toast.success(`${payment.reference} was recorded as paid.`);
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
      <FormField
        label="Date paid"
        type="date"
        required
        max={manilaToday()}
        value={paidOn}
        onChange={(event) => setPaidOn(event.target.value)}
      />
      <FormField
        label={payment.needsReference ? "Reference number" : "Reference number (optional)"}
        required={payment.needsReference}
        maxLength={60}
        value={reference}
        onChange={(event) => setReference(event.target.value)}
      />
      <DocumentField label="Photo of the proof of payment" file={file} onChange={setFile} />
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={saving}>
        {saving ? "Saving…" : "Record as paid"}
      </Button>
    </form>
  );
}
