import { toast } from "sonner";

import { DecisionButtons } from "@/components/shared/decision-buttons";
import { RecordStatus } from "@/components/shared/record-status";
import { Button } from "@/components/ui/button";
import { useBranches } from "@/features/inventory/use-branches";
import { useRecordAction } from "@/lib/database";
import { formatDateTime } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { cancelPrices, reviewPrices, type PriceRequest } from "./menu-service";
import { priceLook } from "./statuses";

/** Price changes with who asked, who decided and why. Waiting ones can be decided here. */
export function PriceList({
  requests,
  showItem,
}: {
  requests: readonly PriceRequest[];
  showItem: boolean;
}) {
  const { labelOf, options } = useBranches();
  const review = useRecordAction(reviewPrices);
  const cancel = useRecordAction(cancelPrices);
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {requests.map((request) => (
        <li
          key={request.id}
          className="flex flex-col gap-3 p-4 lg:flex-row lg:items-start lg:justify-between"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{showItem ? request.item : request.reference}</span>
              <RecordStatus {...priceLook(request.status)} />
            </div>
            <ul className="tabular-nums">
              {request.lines.map((line) => (
                <li key={line.sizeId}>
                  {request.lines.length > 1 && `${line.size}: `}
                  {line.previous === null
                    ? `First price ${pesoExact(line.price)}`
                    : `${pesoExact(line.previous)} to ${pesoExact(line.price)}`}
                  {line.regularPrice !== null &&
                    ` (promo, regular ${pesoExact(line.regularPrice)})`}
                </li>
              ))}
            </ul>
            <p className="text-sm">{request.reason}</p>
            <p className="text-sm text-muted-foreground">
              {[
                showItem && request.reference,
                options.length > 1 && labelOf(request.branchId),
                `${request.requestedBy}, ${formatDateTime(request.requestedAt)}`,
                request.reviewedBy &&
                  request.reviewedAt &&
                  `Decided by ${request.reviewedBy}, ${formatDateTime(request.reviewedAt)}`,
                request.reviewNote,
              ]
                .filter(Boolean)
                .join(". ")}
            </p>
          </div>
          {(request.canReview || request.canCancel) && (
            <div className="flex shrink-0 flex-wrap gap-2">
              {request.canReview && (
                <DecisionButtons
                  id={request.id}
                  reference={request.reference}
                  review={review}
                  rejectNote="The current price stays."
                />
              )}
              {request.canCancel && (
                <Button
                  variant="ghost"
                  className="h-11 text-destructive hover:text-destructive"
                  disabled={cancel.isPending}
                  onClick={() =>
                    void cancel
                      .mutateAsync(request.id)
                      .then(() => toast.success(`${request.reference} was cancelled.`))
                      .catch((error: Error) => toast.error(error.message))
                  }
                >
                  Cancel request
                </Button>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
