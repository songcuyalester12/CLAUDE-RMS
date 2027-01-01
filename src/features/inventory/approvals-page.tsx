import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { formatDateTime, formatDay } from "@/lib/dates";
import { exactQuantity, pesoExact, signedQuantity } from "@/lib/format";
import {
  countsQuery,
  requestsQuery,
  useInventoryAction,
  type StockRequest,
} from "./inventory-service";
import { RejectDialog } from "./reject-dialog";
import { ReviewBadge } from "./review-badge";
import { useBranches } from "./use-branches";

const kinds = {
  opening_balance: "Opening stock",
  adjustment: "Adjustment",
  reversal: "Reversal",
} as const;

export function ApprovalsPage() {
  const { access, can } = useAccess();
  const { labelOf } = useBranches();
  const { data: requests } = useSuspenseQuery(requestsQuery);
  const { data: counts = [] } = useQuery(countsQuery);
  const canApprove = can("inventory.approve");

  const pending = requests.filter((request) => request.status === "pending");
  const decided = requests.filter((request) => request.status !== "pending");
  const waitingCounts = canApprove ? counts.filter((count) => count.status === "submitted") : [];

  return (
    <div className="max-w-5xl space-y-8">
      <PageIntro
        title={canApprove ? "Approvals" : "My requests"}
        description={
          access.role === "owner"
            ? "Stock changes only after you or a manager approves."
            : canApprove
              ? "Stock changes only after approval. Someone else must approve your own requests."
              : "Stock changes once the owner or a manager approves."
        }
      />

      <section aria-labelledby="waiting" className="space-y-3">
        <h2 id="waiting" className="text-lg font-semibold">
          Waiting
        </h2>
        {pending.length === 0 && waitingCounts.length === 0 ? (
          <EmptyNote>Nothing is waiting.</EmptyNote>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {waitingCounts.map((count) => (
              <li
                key={count.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <h3 className="font-medium">
                    Stock count of {count.location}, {formatDay(count.countDate)}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {count.reference}. {labelOf(count.branchId)}. Counted by {count.countedBy},{" "}
                    {count.counted} of {count.items} items.
                  </p>
                </div>
                <Button asChild className="h-11 shrink-0">
                  <Link to="/inventory/counts/$countId" params={{ countId: count.id }}>
                    {count.canReview ? "Review count" : "Open count"}
                  </Link>
                </Button>
              </li>
            ))}
            {pending.map((request) => (
              <PendingRequest key={request.id} request={request} />
            ))}
          </ul>
        )}
      </section>

      {decided.length > 0 && (
        <section aria-labelledby="decided" className="space-y-3">
          <h2 id="decided" className="text-lg font-semibold">
            Recent decisions
          </h2>
          <ul className="divide-y rounded-lg border bg-card">
            {decided.map((request) => (
              <li key={request.id} className="space-y-1 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <RequestTitle request={request} />
                  <ReviewBadge status={request.status} />
                </div>
                <RequestDetails request={request} />
                <p className="text-sm text-muted-foreground">
                  {request.status === "approved" ? "Approved" : "Rejected"} by {request.reviewedBy},{" "}
                  {request.reviewedAt && formatDateTime(request.reviewedAt)}
                  {request.postedAs && `. Recorded as ${request.postedAs}`}
                  {request.reviewNote && `. ${request.reviewNote}`}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function RequestTitle({ request }: { request: StockRequest }) {
  return (
    <h3 className="font-medium">
      {kinds[request.kind]}: {request.ingredient},{" "}
      <span className="tabular-nums">{signedQuantity(request.baseQuantity, request.baseUnit)}</span>
    </h3>
  );
}

function RequestDetails({ request }: { request: StockRequest }) {
  const { labelOf } = useBranches();
  return (
    <>
      <p className="text-sm">
        {request.reason}
        {request.reverses && ` (reverses ${request.reverses})`}
      </p>
      <p className="text-sm text-muted-foreground">
        {request.reference}. {labelOf(request.branchId)}, {request.location}. Requested by{" "}
        {request.requestedBy}, {formatDateTime(request.requestedAt)}
      </p>
    </>
  );
}

function PendingRequest({ request }: { request: StockRequest }) {
  const { can } = useAccess();
  const review = useInventoryAction("reviewRequest");
  const after = request.onHand === null ? null : request.onHand + request.baseQuantity;

  function decide(approve: boolean, note: string) {
    review.mutate(
      { id: request.id, approve, note },
      {
        onSuccess: () =>
          toast.success(`${request.reference} was ${approve ? "approved" : "rejected"}.`),
        onError: (error) => toast.error(error.message),
      },
    );
  }

  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <RequestTitle request={request} />
        <RequestDetails request={request} />
        {request.onHand !== null && after !== null && (
          <p className="text-sm">
            {request.location} now has {exactQuantity(request.onHand, request.baseUnit)}. After
            approval:{" "}
            <strong className={after < 0 ? "text-destructive" : ""}>
              {exactQuantity(after, request.baseUnit)}
            </strong>
            {request.unitCost !== null &&
              `, worth ${pesoExact(Math.abs(request.quantity) * request.unitCost)}`}
          </p>
        )}
      </div>
      {request.canReview && can("inventory.approve") ? (
        <div className="flex shrink-0 gap-2">
          <Button
            className="h-11"
            disabled={review.isPending}
            aria-label={`Approve ${request.reference}`}
            onClick={() => decide(true, "")}
          >
            Approve
          </Button>
          <RejectDialog
            title={`Reject ${request.reference}?`}
            disabled={review.isPending}
            onReject={(note) => decide(false, note)}
          />
        </div>
      ) : (
        <ReviewBadge status="pending" />
      )}
    </li>
  );
}
