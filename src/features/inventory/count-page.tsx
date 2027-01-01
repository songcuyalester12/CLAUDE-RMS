import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatDay } from "@/lib/dates";
import { CountResults } from "./count-results";
import { CountSheet } from "./count-sheet";
import { countQuery, useInventoryAction } from "./inventory-service";
import { ReviewBadge } from "./review-badge";
import { useBranches } from "./use-branches";

export function CountPage({ id }: { id: string }) {
  const { data: count } = useSuspenseQuery(countQuery(id));
  const { labelOf } = useBranches();
  const cancel = useInventoryAction("cancelCount");
  if (!count) return <CountMissing />;

  return (
    <div className="max-w-5xl space-y-5">
      <Button asChild variant="ghost" className="-ml-3 h-10">
        <Link to="/inventory/counts">
          <ArrowLeft aria-hidden="true" /> All counts
        </Link>
      </Button>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold">Count of {count.location}</h1>
            <ReviewBadge status={count.status} />
          </div>
          <p className="mt-1 text-muted-foreground">
            {count.reference}. {labelOf(count.branchId)}. {formatDay(count.countDate)}. Counted by{" "}
            {count.countedBy}
            {count.isBlind && ". Blind count"}
          </p>
          {count.reviewedBy && count.reviewedAt && (
            <p className="mt-1 text-muted-foreground">
              {count.status === "approved" ? "Approved" : "Rejected"} by {count.reviewedBy},{" "}
              {formatDateTime(count.reviewedAt)}
              {count.reviewNote && `. ${count.reviewNote}`}
            </p>
          )}
        </div>
        {count.canCancel && (
          <ConfirmDialog
            trigger={
              <Button
                variant="ghost"
                className="h-11 text-destructive hover:text-destructive"
                disabled={cancel.isPending}
              >
                Cancel count
              </Button>
            }
            title="Cancel this count?"
            description="The quantities entered so far are not used. Stock stays as it is."
            confirmLabel="Cancel count"
            onConfirm={() =>
              cancel.mutate(count.id, {
                onSuccess: () => toast.success("The count was cancelled."),
                onError: (error) => toast.error(error.message),
              })
            }
          />
        )}
      </div>
      {count.canEdit ? (
        <CountSheet key={count.id} count={count} />
      ) : (
        <CountResults key={`${count.id}-${count.status}`} count={count} />
      )}
    </div>
  );
}

export function CountMissing() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-2xl font-semibold">Count not found</h1>
      <p className="mt-3 text-muted-foreground">
        It does not exist, or it belongs to another branch.
      </p>
      <Button asChild className="mt-6 h-11 px-5">
        <Link to="/inventory/counts">All counts</Link>
      </Button>
    </div>
  );
}
