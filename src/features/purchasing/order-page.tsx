import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Pencil } from "lucide-react";
import { toast } from "sonner";

import { DecisionButtons, ReasonDialog } from "@/components/shared/decision-buttons";
import { Panel } from "@/components/shared/panel";
import {
  Facts,
  HistoryPanel,
  RecordHeader,
  RecordMissing,
  Totals,
} from "@/components/shared/record-page";
import { RecordStatus } from "@/components/shared/record-status";
import { RecordTable } from "@/components/shared/record-table";
import { Button } from "@/components/ui/button";
import { termsText } from "@/config/purchasing";
import { useBranches } from "@/features/inventory/use-branches";
import { deliveryLook } from "@/features/receiving/statuses";
import { useRecordAction } from "@/lib/database";
import { formatDateTime, formatDay } from "@/lib/dates";
import { exactQuantity, pesoExact } from "@/lib/format";
import { OrderForm } from "./order-form";
import { PriceCheck } from "./price-check";
import { closeOrder, orderQuery, requestQuery, reviewOrder } from "./purchasing-service";
import { orderLook } from "./statuses";

const back = { to: "/purchasing/orders", label: "All orders" } as const;

export function OrderMissing() {
  return <RecordMissing what="Purchase order" back={back} />;
}

interface OrderPageProps {
  id: string;
  editing: boolean;
  onEdit: (editing: boolean) => void;
}

export function OrderPage({ id, editing, onEdit }: OrderPageProps) {
  const { data: order } = useSuspenseQuery(orderQuery(id));
  const { labelOf } = useBranches();
  const review = useRecordAction(reviewOrder);
  const close = useRecordAction(closeOrder);
  if (!order) return <OrderMissing />;

  const delivered = order.deliveries.some((item) => item.status === "posted");
  if (editing && order.canEdit) {
    return (
      <div className="space-y-5">
        <RecordHeader back={back} title={`Change ${order.reference}`}>
          <p>{labelOf(order.branchId)}</p>
        </RecordHeader>
        <EditOrder id={id} requestId={order.requestId} onDone={() => onEdit(false)} />
      </div>
    );
  }

  return (
    <div className="max-w-6xl space-y-5">
      <RecordHeader
        back={back}
        title={order.reference}
        status={<RecordStatus {...orderLook(order.status, delivered)} />}
        actions={
          <>
            {order.canReview && (
              <DecisionButtons
                id={order.id}
                reference={order.reference}
                review={review}
                rejectNote="It cannot be delivered until it is changed and approved."
              />
            )}
            {order.canReceive && (
              <Button asChild className="h-11">
                <Link to="/stock-receiving/receive/$orderId" params={{ orderId: order.id }}>
                  Receive delivery
                </Link>
              </Button>
            )}
            {order.canEdit && (
              <Button variant="outline" className="h-11 bg-card" onClick={() => onEdit(true)}>
                <Pencil aria-hidden="true" /> Change order
              </Button>
            )}
            {order.canClose && (
              <ReasonDialog
                title={delivered ? `Close ${order.reference}?` : `Cancel ${order.reference}?`}
                description={
                  delivered
                    ? "The items not delivered yet can no longer be received. What arrived stays recorded."
                    : "Nothing can be delivered on it anymore. The request can be ordered again."
                }
                confirmLabel={delivered ? "Close order" : "Cancel order"}
                trigger={
                  <Button variant="ghost" className="h-11 text-destructive hover:text-destructive">
                    {delivered ? "Close order" : "Cancel order"}
                  </Button>
                }
                onConfirm={async (reason) => {
                  await close.mutateAsync({ id: order.id, reason });
                  toast.success(`${order.reference} was ${delivered ? "closed" : "cancelled"}.`);
                }}
              />
            )}
          </>
        }
      >
        <p>
          {order.supplier}. {labelOf(order.branchId)}. Ordered by {order.createdBy},{" "}
          {formatDateTime(order.createdAt)}
        </p>
        {order.closeReason && <p>Reason: {order.closeReason}</p>}
      </RecordHeader>

      <Panel title="Order">
        <Facts
          facts={[
            { label: "Expected delivery", value: formatDay(order.expectedDate) },
            { label: "Payment terms", value: termsText(order.paymentTermsDays) },
            {
              label: "From request",
              value: (
                <Link
                  to="/purchasing/requests/$requestId"
                  params={{ requestId: order.requestId }}
                  className="underline underline-offset-4"
                >
                  {order.requestReference}
                </Link>
              ),
            },
          ]}
        />
      </Panel>
      <RecordTable
        caption="Ordered items"
        rowKey={(line) => line.ingredientId}
        rows={order.lines}
        columns={[
          {
            header: "Ingredient",
            wide: true,
            cell: (line) => <span className="font-medium">{line.name}</span>,
          },
          {
            header: "Ordered",
            numeric: true,
            cell: (line) => (
              <>
                <span className="block font-medium">{exactQuantity(line.quantity, line.unit)}</span>
                {line.requested && (
                  <span className="block text-xs text-muted-foreground">
                    Requested {exactQuantity(line.requested.quantity, line.requested.unit)}
                  </span>
                )}
              </>
            ),
          },
          {
            header: "Accepted",
            numeric: true,
            cell: (line) => exactQuantity(line.accepted, line.unit),
          },
          {
            header: "Still to deliver",
            numeric: true,
            cell: (line) =>
              order.status === "approved" ? exactQuantity(line.outstanding, line.unit) : "None",
          },
          {
            header: "Price",
            numeric: true,
            cell: (line) =>
              line.unitPrice === null ? (
                "Hidden"
              ) : (
                <>
                  <PriceCheck
                    price={line.unitPrice}
                    unit={line.unit}
                    unitFactor={line.unitFactor}
                    baseUnit={line.baseUnit}
                    last={line.lastPurchase}
                    alertPct={order.alertPct}
                  />
                  {line.requested && (
                    <span className="block text-xs text-muted-foreground">
                      Requested at {pesoExact(line.requested.unitPrice)} per {line.requested.unit}
                    </span>
                  )}
                </>
              ),
          },
          {
            header: "Total",
            numeric: true,
            cell: (line) =>
              line.unitPrice === null ? "Hidden" : pesoExact(line.quantity * line.unitPrice),
          },
        ]}
      />
      {order.amounts && (
        <Totals
          rows={[
            { label: "Items", value: pesoExact(order.amounts.subtotal) },
            ...(order.amounts.discount > 0
              ? [{ label: "Discount", value: pesoExact(-order.amounts.discount) }]
              : []),
            ...(order.taxMode !== "none"
              ? [
                  {
                    label:
                      order.taxMode === "included"
                        ? `VAT inside, ${order.taxRatePct}%`
                        : `VAT, ${order.taxRatePct}%`,
                    value: pesoExact(order.amounts.tax),
                  },
                ]
              : []),
            { label: "Total", value: pesoExact(order.amounts.total) },
          ]}
        />
      )}

      {order.deliveries.length > 0 && (
        <Panel title="Deliveries">
          <ul className="divide-y">
            {order.deliveries.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
              >
                <span>
                  <Link
                    to="/stock-receiving/deliveries/$deliveryId"
                    params={{ deliveryId: item.id }}
                    className="font-medium underline underline-offset-4"
                  >
                    {item.reference}
                  </Link>
                  <span className="block text-sm text-muted-foreground">
                    Document {item.documentNo}. {formatDateTime(item.receivedAt)}
                  </span>
                </span>
                <RecordStatus {...deliveryLook(item.status)} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <HistoryPanel entries={order.history} />
    </div>
  );
}

function EditOrder({
  id,
  requestId,
  onDone,
}: {
  id: string;
  requestId: string;
  onDone: () => void;
}) {
  const { data: order } = useSuspenseQuery(orderQuery(id));
  const { data: request } = useSuspenseQuery(requestQuery(requestId));
  if (!order || !request) return <OrderMissing />;
  return (
    <>
      <Button variant="outline" className="h-11 bg-card" onClick={onDone}>
        Stop changing
      </Button>
      <OrderForm request={request} order={order} onSaved={onDone} />
    </>
  );
}
