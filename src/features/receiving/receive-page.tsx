import { useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { DocumentField } from "@/components/shared/document-field";
import { FormError, FormField } from "@/components/shared/form-field";
import { EmptyNote } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { RecordHeader, RecordMissing, Totals } from "@/components/shared/record-page";
import { SelectField } from "@/components/shared/select-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { unitWord } from "@/config/inventory";
import {
  documentTypes,
  itemConditions,
  taxModes,
  type DocumentType,
  type ItemCondition,
  type TaxMode,
} from "@/config/purchasing";
import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { documentTotals } from "@/features/purchasing/amounts";
import { orderQuery, type PurchaseOrder } from "@/features/purchasing/purchasing-service";
import { useRecordAction } from "@/lib/database";
import { formatDay, manilaToday } from "@/lib/dates";
import { uploadDocument } from "@/lib/documents";
import { exactQuantity, pesoExact } from "@/lib/format";
import { recordDelivery } from "./receiving-service";

const back = { to: "/stock-receiving", label: "Stock receiving" } as const;

export function ReceiveMissing() {
  return <RecordMissing what="Purchase order" back={back} />;
}

export function ReceivePage({ orderId }: { orderId: string }) {
  const { data: order } = useSuspenseQuery(orderQuery(orderId));
  const { labelOf } = useBranches();
  if (!order) return <ReceiveMissing />;
  return (
    <div className="max-w-6xl space-y-5">
      <RecordHeader back={back} title={`Receive ${order.reference}`}>
        <p>
          {order.supplier}. {labelOf(order.branchId)}. Due {formatDay(order.expectedDate)}
        </p>
      </RecordHeader>
      {order.canReceive ? (
        <ReceiveForm key={order.id} order={order} />
      ) : (
        <EmptyNote>This order is not open for delivery.</EmptyNote>
      )}
    </div>
  );
}

interface LineDraft {
  delivered: string;
  rejected: string;
  price: string;
  locationId: string;
  expiryDate: string;
  condition: ItemCondition;
  remarks: string;
}

function ReceiveForm({ order }: { order: PurchaseOrder }) {
  const navigate = useNavigate();
  const { access } = useAccess();
  const { locationsOf } = useBranches();
  const record = useRecordAction(recordDelivery);
  const locations = locationsOf(order.branchId);
  const taxRate =
    access.branches.find((branch) => branch.id === order.branchId)?.tax.vatRatePct ?? 0;

  // Sent with the form, so pressing the button twice records one delivery.
  const [id] = useState(() => crypto.randomUUID());
  const [lines, setLines] = useState<Record<string, LineDraft>>(() =>
    Object.fromEntries(
      order.lines.map((line) => [
        line.ingredientId,
        {
          delivered: "",
          rejected: "",
          price: "",
          locationId: line.storageLocationId ?? "",
          expiryDate: "",
          condition: "good",
          remarks: "",
        },
      ]),
    ),
  );
  const [documentType, setDocumentType] = useState<DocumentType>("invoice");
  const [documentNo, setDocumentNo] = useState("");
  const [documentDate, setDocumentDate] = useState(() => manilaToday());
  const [discount, setDiscount] = useState("");
  const [taxMode, setTaxMode] = useState<TaxMode>(order.taxMode);
  const [rest, setRest] = useState<"later" | "never" | "">("");
  const [file, setFile] = useState<File | null>(null);
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const drafts = order.lines.flatMap((line) => {
    const draft = lines[line.ingredientId];
    return draft ? [{ line, draft }] : [];
  });
  const accepted = (draft: LineDraft) => Number(draft.delivered) - Number(draft.rejected);
  const incomplete = drafts.some(({ line, draft }) => accepted(draft) < line.outstanding);
  const totals = documentTotals(
    drafts.map(({ draft }) => ({ quantity: accepted(draft), price: Number(draft.price) })),
    Number(discount),
    taxMode,
    taxRate,
  );

  function change(ingredientId: string, next: Partial<LineDraft>) {
    setLines((current) => {
      const draft = current[ingredientId];
      return draft ? { ...current, [ingredientId]: { ...draft, ...next } } : current;
    });
  }

  function findProblem(): string | null {
    const arrived = drafts.filter(({ draft }) => Number(draft.delivered) > 0);
    if (arrived.length === 0) return "Enter what was delivered.";
    for (const { line, draft } of arrived) {
      if (accepted(draft) < 0) return `${line.name}: more was rejected than delivered.`;
      if (!(Number(draft.price) > 0)) return `Enter the invoice price of ${line.name}.`;
      if (Number(draft.rejected) > 0 && draft.condition === "good")
        return `Choose what is wrong with the rejected ${line.name}.`;
      if (accepted(draft) > 0 && !draft.locationId) return `Choose where ${line.name} is stored.`;
    }
    if (!documentNo.trim()) return "Enter the invoice or delivery receipt number.";
    if (incomplete && !rest) return "Say whether the missing items will still come.";
    return null;
  }

  async function submit() {
    const found = findProblem();
    setProblem(found);
    if (found) return;
    setSaving(true);
    try {
      const documentPath = file ? await uploadDocument(order.branchId, file) : null;
      const outcome = await record.mutateAsync({
        id,
        orderId: order.id,
        documentType,
        documentNo,
        documentDate,
        discount: Number(discount || 0),
        taxMode,
        isFinal: incomplete && rest === "never",
        documentPath,
        remarks,
        lines: drafts
          .filter(({ draft }) => Number(draft.delivered) > 0)
          .map(({ line, draft }) => ({
            ingredientId: line.ingredientId,
            delivered: Number(draft.delivered),
            rejected: Number(draft.rejected || 0),
            price: Number(draft.price),
            locationId: draft.locationId || null,
            expiryDate: draft.expiryDate || null,
            condition: draft.condition,
            remarks: draft.remarks,
          })),
      });
      toast.success(
        outcome.status === "posted"
          ? `${outcome.reference} was added to stock.`
          : `${outcome.reference} differs from the order. Stock changes once it is approved.`,
      );
      await navigate({
        to: "/stock-receiving/deliveries/$deliveryId",
        params: { deliveryId: id },
      });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Please try again.");
      setSaving(false);
    }
  }

  return (
    <form
      className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="space-y-4">
        {drafts.map(({ line, draft }) => (
          <fieldset
            key={line.ingredientId}
            className="space-y-4 rounded-lg border bg-card p-4 sm:p-5"
          >
            <legend className="sr-only">{line.name}</legend>
            <div>
              <h2 className="font-semibold">{line.name}</h2>
              <p className="text-sm text-muted-foreground">
                Ordered {exactQuantity(line.quantity, line.unit)}. Still to deliver:{" "}
                <strong className="font-medium text-foreground">
                  {exactQuantity(line.outstanding, line.unit)}
                </strong>
                {line.unit !== line.baseUnit &&
                  `. 1 ${unitWord(line.unit)} = ${exactQuantity(line.unitFactor, line.baseUnit)}`}
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                label={`Delivered (${line.unit})`}
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={draft.delivered}
                onChange={(event) => change(line.ingredientId, { delivered: event.target.value })}
              />
              <FormField
                label={`Rejected (${line.unit})`}
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={draft.rejected}
                onChange={(event) => change(line.ingredientId, { rejected: event.target.value })}
              />
              <FormField
                label={`Invoice price per ${unitWord(line.unit)} (₱)`}
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={draft.price}
                onChange={(event) => change(line.ingredientId, { price: event.target.value })}
                {...(line.unitPrice !== null && {
                  hint: `Ordered at ${pesoExact(line.unitPrice)}`,
                })}
              />
              <SelectField
                label="Condition"
                value={draft.condition}
                onChange={(condition) => change(line.ingredientId, { condition })}
                options={itemConditions}
              />
              <SelectField
                label="Store it in"
                value={draft.locationId}
                onChange={(locationId) => change(line.ingredientId, { locationId })}
                options={locations}
                placeholder="Choose a place"
              />
              <FormField
                label="Expiry date (if any)"
                type="date"
                value={draft.expiryDate}
                onChange={(event) => change(line.ingredientId, { expiryDate: event.target.value })}
              />
            </div>
            {Number(draft.rejected) > 0 && (
              <FormField
                label="What was wrong with it?"
                maxLength={300}
                value={draft.remarks}
                onChange={(event) => change(line.ingredientId, { remarks: event.target.value })}
              />
            )}
            {Number(draft.delivered) > 0 && accepted(draft) >= 0 && (
              <p className="rounded-md bg-muted px-3 py-2 text-sm" aria-live="polite">
                Accepted: <strong>{exactQuantity(accepted(draft), line.unit)}</strong>
                {line.unit !== line.baseUnit &&
                  `, ${exactQuantity(accepted(draft) * line.unitFactor, line.baseUnit)} added to stock`}
              </p>
            )}
          </fieldset>
        ))}
      </div>
      <Panel title="Document">
        <div className="space-y-4">
          <SelectField
            label="Type"
            value={documentType}
            onChange={setDocumentType}
            options={documentTypes}
          />
          <FormField
            label="Invoice or receipt number"
            maxLength={40}
            value={documentNo}
            onChange={(event) => setDocumentNo(event.target.value)}
          />
          <FormField
            label="Date on the document"
            type="date"
            required
            max={manilaToday()}
            value={documentDate}
            onChange={(event) => setDocumentDate(event.target.value)}
          />
          <DocumentField
            label="Photo of the document"
            hint="Without a photo, someone has to approve the delivery."
            file={file}
            onChange={setFile}
          />
          <FormField
            label="Discount on the invoice (₱)"
            type="number"
            inputMode="decimal"
            min={0}
            step={0.01}
            value={discount}
            onChange={(event) => setDiscount(event.target.value)}
            {...(order.amounts &&
              order.amounts.discount > 0 && {
                hint: `The order has a discount of ${pesoExact(order.amounts.discount)}.`,
              })}
          />
          <SelectField label="VAT" value={taxMode} onChange={setTaxMode} options={taxModes} />
          {incomplete && (
            <SelectField
              label="Items not accepted yet"
              value={rest}
              onChange={setRest}
              placeholder="Will they still come?"
              options={[
                { value: "later", label: "They will come later" },
                { value: "never", label: "No more is coming" },
              ]}
            />
          )}
          <TextAreaField
            label="Remarks (optional)"
            value={remarks}
            onChange={(event) => setRemarks(event.target.value)}
          />
          <Totals
            rows={[
              { label: "Accepted items", value: pesoExact(totals.subtotal) },
              ...(totals.discount > 0
                ? [{ label: "Discount", value: pesoExact(-totals.discount) }]
                : []),
              ...(taxMode !== "none"
                ? [
                    {
                      label: taxMode === "included" ? "VAT inside" : "VAT",
                      value: pesoExact(totals.tax),
                    },
                  ]
                : []),
              { label: "To pay", value: pesoExact(totals.total) },
            ]}
          />
          <p className="text-sm text-muted-foreground">
            Compare this with the total on the paper. Only accepted items are paid.
          </p>
          <FormError message={problem} />
          <Button type="submit" className="h-11 w-full" disabled={saving}>
            {saving ? "Saving…" : "Record delivery"}
          </Button>
        </div>
      </Panel>
    </form>
  );
}
