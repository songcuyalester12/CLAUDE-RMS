import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { DecisionButtons, ReasonDialog } from "@/components/shared/decision-buttons";
import { DocumentPreview } from "@/components/shared/document-field";
import { Panel } from "@/components/shared/panel";
import { Facts, RecordHeader, RecordMissing, Totals } from "@/components/shared/record-page";
import { RecordStatus } from "@/components/shared/record-status";
import { RecordTable, type RecordColumn } from "@/components/shared/record-table";
import { Button } from "@/components/ui/button";
import { documentTypes, itemConditions } from "@/config/purchasing";
import { canOpen } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { issueText } from "@/features/purchasing/statuses";
import { useRecordAction } from "@/lib/database";
import { formatDateTime, formatDay } from "@/lib/dates";
import { exactQuantity, pesoExact, unitCost } from "@/lib/format";
import { deliveryQuery, reverseDelivery, reviewDelivery, type Delivery } from "./receiving-service";
import { deliveryLook } from "./statuses";

const back = { to: "/stock-receiving", label: "Stock receiving" } as const;

export function DeliveryMissing() {
  return <RecordMissing what="Delivery" back={back} />;
}

export function DeliveryPage({ id }: { id: string }) {
  const { data: delivery } = useSuspenseQuery(deliveryQuery(id));
  const { labelOf } = useBranches();
  const { access, shownRole } = useAccess();
  const review = useRecordAction(reviewDelivery);
  const reverse = useRecordAction(reverseDelivery);
  if (!delivery) return <DeliveryMissing />;
  const { amounts } = delivery;

  const columns: RecordColumn<Delivery["lines"][number]>[] = [
    {
      header: "Ingredient",
      wide: true,
      cell: (line) => (
        <>
          <span className="block font-medium">{line.name}</span>
          {line.location && (
            <span className="block text-muted-foreground">Stored in {line.location}</span>
          )}
          {line.movement && (
            <span className="block text-muted-foreground">Recorded as {line.movement}</span>
          )}
        </>
      ),
    },
    {
      header: "Expected",
      numeric: true,
      cell: (line) => exactQuantity(line.expected, line.unit),
    },
    {
      header: "Delivered",
      numeric: true,
      cell: (line) => exactQuantity(line.delivered, line.unit),
    },
    {
      header: "Rejected",
      numeric: true,
      cell: (line) => (line.rejected > 0 ? exactQuantity(line.rejected, line.unit) : "None"),
    },
    {
      header: "Accepted",
      numeric: true,
      cell: (line) => (
        <>
          <span className="block font-medium">{exactQuantity(line.accepted, line.unit)}</span>
          {line.unit !== line.baseUnit && (
            <span className="block text-xs text-muted-foreground">
              {exactQuantity(line.accepted * line.unitFactor, line.baseUnit)}
            </span>
          )}
        </>
      ),
    },
    {
      header: "Condition",
      cell: (line) => (
        <>
          {itemConditions.find((item) => item.value === line.condition)?.label}
          {line.expiryDate && (
            <span className="block text-muted-foreground">
              Expires {formatDay(line.expiryDate)}
            </span>
          )}
          {line.remarks && <span className="block text-muted-foreground">{line.remarks}</span>}
        </>
      ),
    },
    ...(amounts
      ? ([
          {
            header: "Invoice price",
            numeric: true,
            cell: (line) =>
              line.prices && (
                <>
                  <span className="block font-medium">
                    {pesoExact(line.prices.unitPrice)} per {line.unit}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Costs {unitCost(line.prices.netCost / line.unitFactor, line.baseUnit)}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Ordered {unitCost(line.prices.orderNetCost / line.unitFactor, line.baseUnit)}
                  </span>
                </>
              ),
          },
        ] satisfies RecordColumn<Delivery["lines"][number]>[])
      : []),
  ];

  return (
    <div className="max-w-6xl space-y-5">
      <RecordHeader
        back={back}
        title={delivery.reference}
        status={<RecordStatus {...deliveryLook(delivery.status)} />}
        actions={
          <>
            {delivery.canReview && (
              <DecisionButtons
                id={delivery.id}
                reference={delivery.reference}
                review={review}
                rejectNote="Nothing is added to stock and no bill is made. The delivery can be recorded again."
              />
            )}
            {delivery.canReverse && (
              <ReasonDialog
                title={`Reverse ${delivery.reference}?`}
                description="Takes the accepted items out of stock and cancels the bill. The original stays on record, and the order opens again."
                confirmLabel="Reverse delivery"
                trigger={
                  <Button variant="outline" className="h-11 bg-card">
                    Reverse delivery
                  </Button>
                }
                onConfirm={async (reason) => {
                  await reverse.mutateAsync({ id: delivery.id, reason });
                  toast.success(`${delivery.reference} was reversed.`);
                }}
              />
            )}
          </>
        }
      >
        <p>
          {delivery.supplier}. {labelOf(delivery.branchId)}. Received by {delivery.receivedBy},{" "}
          {formatDateTime(delivery.receivedAt)}
        </p>
        {delivery.reviewedBy && delivery.reviewedAt && (
          <p>
            {delivery.status === "rejected" ? "Rejected" : "Approved"} by {delivery.reviewedBy},{" "}
            {formatDateTime(delivery.reviewedAt)}
            {delivery.reviewNote && `. ${delivery.reviewNote}`}
          </p>
        )}
        {delivery.reversedBy && delivery.reversedAt && (
          <p>
            Reversed by {delivery.reversedBy}, {formatDateTime(delivery.reversedAt)}.{" "}
            {delivery.reversalReason}
          </p>
        )}
      </RecordHeader>

      {delivery.issues.length > 0 && (
        <section
          aria-labelledby="issues"
          className="rounded-lg border border-warning bg-card p-4 sm:p-5"
        >
          <h2 id="issues" className="flex items-center gap-2 font-semibold">
            <TriangleAlert className="size-5 text-warning" aria-hidden="true" /> Different from the
            order
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {delivery.issues.map((issue) => (
              <li key={`${issue.code}-${issue.item ?? ""}`}>{issueText(issue)}</li>
            ))}
          </ul>
        </section>
      )}

      <Panel title="Document">
        <Facts
          facts={[
            {
              label:
                documentTypes.find((type) => type.value === delivery.documentType)?.label ??
                "Document",
              value: delivery.documentNo,
            },
            { label: "Dated", value: formatDay(delivery.documentDate) },
            amounts !== null && { label: "Payment due", value: formatDay(delivery.dueDate) },
            {
              label: "Purchase order",
              value: !canOpen(access, "purchasing", shownRole) ? (
                delivery.orderReference
              ) : (
                <Link
                  to="/purchasing/orders/$orderId"
                  params={{ orderId: delivery.orderId }}
                  className="underline underline-offset-4"
                >
                  {delivery.orderReference}
                </Link>
              ),
            },
            { label: "Remarks", value: delivery.remarks ?? "None" },
          ]}
        />
        <div className="mt-5">
          {delivery.documentPath ? (
            <DocumentPreview path={delivery.documentPath} label="Invoice or delivery receipt" />
          ) : (
            <p className="text-muted-foreground">
              {delivery.hasDocument
                ? "The photo shows prices, so your role cannot open it."
                : "No photo was added."}
            </p>
          )}
        </div>
      </Panel>
      <RecordTable
        caption="Delivered items"
        columns={columns}
        rows={delivery.lines}
        rowKey={(line) => line.ingredientId}
      />
      {amounts && (
        <Totals
          rows={[
            { label: "Accepted items", value: pesoExact(amounts.subtotal) },
            ...(amounts.discount > 0
              ? [{ label: "Discount", value: pesoExact(-amounts.discount) }]
              : []),
            ...(delivery.taxMode !== "none"
              ? [
                  {
                    label: delivery.taxMode === "included" ? "VAT inside" : "VAT",
                    value: pesoExact(amounts.tax),
                  },
                ]
              : []),
            ...(amounts.paid > 0
              ? [
                  { label: "Bill", value: pesoExact(amounts.total) },
                  { label: "Paid", value: pesoExact(-amounts.paid) },
                  { label: "Still owed", value: pesoExact(amounts.total - amounts.paid) },
                ]
              : [{ label: "Bill", value: pesoExact(amounts.total) }]),
          ]}
        />
      )}
    </div>
  );
}
