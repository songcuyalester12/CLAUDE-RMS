import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { Totals } from "@/components/shared/record-page";
import { SelectField } from "@/components/shared/select-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { taxModes, type TaxMode } from "@/config/purchasing";
import { useAccess } from "@/features/access/access-context";
import { ingredientsQuery } from "@/features/inventory/inventory-service";
import { suppliersQuery } from "@/features/suppliers/suppliers-service";
import { useRecordAction } from "@/lib/database";
import { manilaToday } from "@/lib/dates";
import { exactQuantity, pesoExact } from "@/lib/format";
import { documentTotals } from "./amounts";
import { LinesEditor, readLines, type DraftLine } from "./lines-editor";
import { saveOrder, type PurchaseOrder, type PurchaseRequest } from "./purchasing-service";

interface OrderFormProps {
  request: PurchaseRequest;
  /** Leave out to place a new order. */
  order?: PurchaseOrder;
  onSaved: (id: string) => void;
}

export function OrderForm({ request, order, onSaved }: OrderFormProps) {
  const { access } = useAccess();
  const { data: allIngredients } = useSuspenseQuery(ingredientsQuery);
  const { data: suppliers } = useSuspenseQuery(suppliersQuery);
  const save = useRecordAction(saveOrder);
  const branch = access.branches.find((item) => item.id === request.branchId);
  const taxRate = branch?.tax.vatRatePct ?? 0;
  const isOwner = access.role === "owner";

  const [id] = useState(() => order?.id ?? crypto.randomUUID());
  const [supplierId, setSupplierId] = useState(order?.supplierId ?? request.supplierId ?? "");
  const [expectedDate, setExpectedDate] = useState(
    order?.expectedDate ?? request.requiredDate ?? "",
  );
  const supplier = suppliers.find((item) => item.id === supplierId);
  const [terms, setTerms] = useState(order ? String(order.paymentTermsDays) : "");
  const [discount, setDiscount] = useState(
    order?.amounts?.discount ? String(order.amounts.discount) : "",
  );
  const [taxMode, setTaxMode] = useState<TaxMode>(order?.taxMode ?? "none");
  const [reason, setReason] = useState("");
  const [lines, setLines] = useState<DraftLine[]>(() =>
    (order ?? request).lines.map((line) => ({
      key: line.ingredientId,
      ingredientId: line.ingredientId,
      quantity: String(line.quantity),
      unit: line.unit,
      price: line.unitPrice === null ? "" : String(line.unitPrice),
    })),
  );
  const [problem, setProblem] = useState<string | null>(null);

  const options = allIngredients.filter((item) =>
    request.lines.some((line) => line.ingredientId === item.id),
  );
  const totals = documentTotals(
    lines.map((line) => ({ quantity: Number(line.quantity), price: Number(line.price) })),
    Number(discount),
    taxMode,
    taxRate,
  );
  const usualTerms = supplier?.paymentTermsDays ?? 0;

  function allowed(ingredientId: string): string | null {
    const line = request.lines.find((item) => item.ingredientId === ingredientId);
    if (!line || line.unitPrice === null) return null;
    return `Approved request: ${exactQuantity(line.quantity, line.unit)} at ${pesoExact(line.unitPrice)} per ${line.unit}`;
  }

  function submit() {
    setProblem(null);
    const ready = readLines(lines, options);
    if (typeof ready === "string") return setProblem(ready);
    if (ready.length === 0) return setProblem("Add at least one item.");
    if (!supplierId) return setProblem("Choose a supplier.");
    if (!expectedDate) return setProblem("Choose the delivery date.");
    if (order && reason.trim().length < 3) return setProblem("Write why the order changes.");
    save
      .mutateAsync({
        id,
        requestId: request.id,
        supplierId,
        expectedDate,
        paymentTermsDays: terms === "" ? usualTerms : Number(terms),
        discount: Number(discount || 0),
        taxMode,
        lines: ready,
        reason: order ? reason : null,
      })
      .then((outcome) => {
        toast.success(
          outcome.status === "approved"
            ? `${outcome.reference} is approved and waiting for delivery.`
            : `${outcome.reference} was sent for approval.`,
        );
        onSaved(id);
      })
      .catch((error: Error) => setProblem(error.message));
  }

  return (
    <form
      className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Panel title="Items" description={`From approved request ${request.reference}`}>
        <LinesEditor
          lines={lines}
          onChange={setLines}
          options={options}
          branchId={request.branchId}
          alertPct={request.alertPct}
          allowed={allowed}
        />
      </Panel>
      <Panel title="Order">
        <div className="space-y-4">
          <SelectField
            label="Supplier"
            value={supplierId}
            onChange={setSupplierId}
            placeholder="Choose a supplier"
            options={suppliers
              .filter(
                (item) =>
                  item.restaurantId === branch?.restaurantId &&
                  (item.isActive || item.id === order?.supplierId),
              )
              .map((item) => ({ value: item.id, label: item.name }))}
          />
          <FormField
            label="Expected delivery"
            type="date"
            min={manilaToday()}
            value={expectedDate}
            onChange={(event) => setExpectedDate(event.target.value)}
          />
          <FormField
            label="Days to pay"
            type="number"
            inputMode="numeric"
            min={0}
            max={365}
            step={1}
            placeholder={String(usualTerms)}
            hint="0 means cash on delivery."
            value={terms}
            onChange={(event) => setTerms(event.target.value)}
          />
          <FormField
            label="Discount on the whole order (₱)"
            type="number"
            inputMode="decimal"
            min={0}
            step={0.01}
            value={discount}
            onChange={(event) => setDiscount(event.target.value)}
          />
          <SelectField label="VAT" value={taxMode} onChange={setTaxMode} options={taxModes} />
          <Totals
            rows={[
              { label: "Items", value: pesoExact(totals.subtotal) },
              ...(totals.discount > 0
                ? [{ label: "Discount", value: pesoExact(-totals.discount) }]
                : []),
              ...(taxMode !== "none"
                ? [
                    {
                      label:
                        taxMode === "included" ? `VAT inside, ${taxRate}%` : `VAT, ${taxRate}%`,
                      value: pesoExact(totals.tax),
                    },
                  ]
                : []),
              { label: "Total", value: pesoExact(totals.total) },
            ]}
          />
          {order && (
            <TextAreaField
              label="Why does it change?"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
          {!isOwner && (
            <p className="rounded-md bg-muted px-3 py-2 text-sm">
              {order
                ? "Any change except the delivery date needs a new approval."
                : "Higher prices, larger quantities or another supplier than requested need a new approval."}
            </p>
          )}
          <FormError message={problem} />
          <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
            {save.isPending ? "Saving…" : order ? "Save changes" : "Place order"}
          </Button>
        </div>
      </Panel>
    </form>
  );
}
