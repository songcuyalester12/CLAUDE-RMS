import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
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
import { useBranches } from "@/features/inventory/use-branches";
import { useRecordAction } from "@/lib/database";
import { formatDay } from "@/lib/dates";
import { exactQuantity, pesoExact } from "@/lib/format";
import { PriceCheck } from "./price-check";
import { cancelRequest, requestQuery, reviewRequest } from "./purchasing-service";
import { RequestForm } from "./request-form";
import { requestLook } from "./statuses";

const back = { to: "/purchasing/requests", label: "All requests" } as const;

export function RequestMissing() {
  return <RecordMissing what="Request" back={back} />;
}

export function RequestPage({ id }: { id: string }) {
  const { data: request } = useSuspenseQuery(requestQuery(id));
  const { labelOf } = useBranches();
  const review = useRecordAction(reviewRequest);
  const cancel = useRecordAction(cancelRequest);
  if (!request) return <RequestMissing />;

  const isDraft = request.status === "draft";
  return (
    <div className="max-w-6xl space-y-5">
      <RecordHeader
        back={back}
        title={request.reference}
        status={<RecordStatus {...requestLook(request.status, request.orderReference)} />}
        actions={
          <>
            {request.canReview && (
              <DecisionButtons
                id={request.id}
                reference={request.reference}
                review={review}
                rejectNote="Nothing is ordered."
              />
            )}
            {request.canOrder && (
              <Button asChild className="h-11">
                <Link to="/purchasing/orders/new" search={{ request: request.id }}>
                  Create purchase order
                </Link>
              </Button>
            )}
            {request.orderId && (
              <Button asChild variant="outline" className="h-11 bg-card">
                <Link to="/purchasing/orders/$orderId" params={{ orderId: request.orderId }}>
                  Open {request.orderReference}
                </Link>
              </Button>
            )}
            {request.canCancel && (
              <ReasonDialog
                title={`Cancel ${request.reference}?`}
                confirmLabel="Cancel request"
                trigger={
                  <Button variant="ghost" className="h-11 text-destructive hover:text-destructive">
                    Cancel request
                  </Button>
                }
                onConfirm={async (reason) => {
                  await cancel.mutateAsync({ id: request.id, reason });
                  toast.success(`${request.reference} was cancelled.`);
                }}
              />
            )}
          </>
        }
      >
        <p>
          {labelOf(request.branchId)}. Requested by {request.requestedBy}
        </p>
      </RecordHeader>

      {isDraft && request.isMine ? (
        <RequestForm key={request.id} request={request} />
      ) : (
        <>
          <Panel title="Request">
            <Facts
              facts={[
                { label: "Reason", value: request.reason || "None" },
                {
                  label: "Needed by",
                  value: request.requiredDate ? formatDay(request.requiredDate) : "Not set",
                },
                { label: "Preferred supplier", value: request.supplier ?? "No preference" },
              ]}
            />
          </Panel>
          <RecordTable
            caption="Requested items"
            rowKey={(line) => line.ingredientId}
            rows={request.lines}
            columns={[
              {
                header: "Ingredient",
                wide: true,
                cell: (line) => <span className="font-medium">{line.name}</span>,
              },
              {
                header: request.status === "pending" ? "In stock now" : "Stock when requested",
                numeric: true,
                cell: (line) =>
                  line.stock === null
                    ? "Not shown during a count"
                    : exactQuantity(line.stock, line.baseUnit),
              },
              {
                header: "Requested",
                numeric: true,
                cell: (line) => exactQuantity(line.quantity, line.unit),
              },
              {
                header: "Estimated price",
                numeric: true,
                cell: (line) =>
                  line.unitPrice === null ? (
                    "Hidden"
                  ) : (
                    <PriceCheck
                      price={line.unitPrice}
                      unit={line.unit}
                      unitFactor={line.unitFactor}
                      baseUnit={line.baseUnit}
                      last={line.lastPurchase}
                      alertPct={request.alertPct}
                    />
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
          {request.total !== null && (
            <Totals rows={[{ label: "Estimated total", value: pesoExact(request.total) }]} />
          )}
        </>
      )}
      {request.history.length > 0 && <HistoryPanel entries={request.history} />}
    </div>
  );
}
