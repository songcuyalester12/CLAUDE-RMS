import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormError } from "@/components/shared/form-field";
import { EmptyNote } from "@/components/shared/page-intro";
import { RecordTable, type RecordColumn } from "@/components/shared/record-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAccess } from "@/features/access/access-context";
import { exactQuantity, pesoExact, signedQuantity } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useInventoryAction, type CountLine, type StockCount } from "./inventory-service";
import { RejectDialog } from "./reject-dialog";

/** A submitted or finished count: expected against counted, and the decision. */
export function CountResults({ count }: { count: StockCount }) {
  const { can } = useAccess();
  const review = useInventoryAction("reviewCount");
  const [explanations, setExplanations] = useState<Record<string, string>>({});
  const showCosts = can("inventory.view_costs") && count.expectedVisible;
  const canReview = count.canReview && can("inventory.approve");
  const counted = count.lines.filter((line) => line.counted !== null);
  const skipped = count.lines.length - counted.length;
  const changed = counted.filter((line) => line.variance !== null && line.variance !== 0);
  const total = changed.reduce((sum, line) => sum + (line.varianceValue ?? 0), 0);

  const columns: RecordColumn<CountLine>[] = [
    {
      header: "Ingredient",
      wide: true,
      cell: (line) => (
        <>
          <span className="block font-medium">{line.name}</span>
          <span className="block text-muted-foreground">{line.code}</span>
        </>
      ),
    },
    ...(count.expectedVisible
      ? ([
          {
            header: "Expected",
            numeric: true,
            cell: (line) => line.expected !== null && exactQuantity(line.expected, line.baseUnit),
          },
        ] satisfies RecordColumn<CountLine>[])
      : []),
    {
      header: "Counted",
      numeric: true,
      cell: (line) => line.counted !== null && exactQuantity(line.counted, line.baseUnit),
    },
    ...(count.expectedVisible
      ? ([
          {
            header: "Difference",
            numeric: true,
            cell: (line) => (
              <span
                className={cn(
                  "font-medium",
                  line.variance !== null && line.variance < 0 && "text-destructive",
                )}
              >
                {line.variance ? signedQuantity(line.variance, line.baseUnit) : "None"}
              </span>
            ),
          },
        ] satisfies RecordColumn<CountLine>[])
      : []),
    ...(showCosts
      ? ([
          {
            header: "Peso difference",
            numeric: true,
            cell: (line) =>
              line.variance && line.varianceValue === null
                ? "No cost set"
                : pesoExact(line.varianceValue ?? 0),
          },
        ] satisfies RecordColumn<CountLine>[])
      : []),
    {
      header: "Explanation",
      wide: true,
      cell: (line) =>
        canReview && line.variance && !line.explanation ? (
          <Input
            className="h-11 min-w-52 bg-card text-base"
            aria-label={`Explanation for ${line.name}`}
            placeholder="Explain the difference"
            maxLength={480}
            value={explanations[line.ingredientId] ?? ""}
            onChange={(event) =>
              setExplanations((current) => ({
                ...current,
                [line.ingredientId]: event.target.value,
              }))
            }
          />
        ) : (
          line.explanation
        ),
    },
  ];

  const decide = (approve: boolean, note: string) =>
    review.mutate(
      { id: count.id, approve, note, explanations },
      {
        onSuccess: () =>
          toast.success(`${count.reference} was ${approve ? "approved" : "rejected"}.`),
      },
    );

  return (
    <div className="space-y-5">
      {count.needsOtherApprover && (
        <p className="rounded-lg border border-dashed border-input bg-card px-4 py-3 text-sm">
          You made this count, so the owner or another manager must approve it.
        </p>
      )}
      {!count.expectedVisible && count.status !== "cancelled" && (
        <p className="text-muted-foreground">
          Expected stock stays hidden until this blind count is approved.
        </p>
      )}
      {count.expectedVisible && counted.length > 0 && (
        <p>
          {changed.length === 0
            ? "Everything counted matches the records."
            : `${changed.length} of ${counted.length} counted items differ.`}
          {showCosts && changed.length > 0 && (
            <>
              {" "}
              Total difference:{" "}
              <strong className={cn("tabular-nums", total < 0 && "text-destructive")}>
                {pesoExact(total)}
              </strong>
            </>
          )}
        </p>
      )}
      {counted.length === 0 ? (
        <EmptyNote>Nothing was counted.</EmptyNote>
      ) : (
        <RecordTable
          caption="Count results"
          columns={columns}
          rows={counted}
          rowKey={(line) => line.ingredientId}
        />
      )}
      {skipped > 0 && (
        <p className="text-sm text-muted-foreground">
          {skipped === 1 ? "1 item was" : `${skipped} items were`} not counted. Their stock does not
          change.
        </p>
      )}
      <FormError message={review.error?.message ?? null} />
      {canReview && (
        <div className="flex flex-wrap gap-2">
          <ConfirmDialog
            trigger={
              <Button className="h-11" disabled={review.isPending}>
                Approve count
              </Button>
            }
            title="Approve this count?"
            description={
              changed.length === 0
                ? "Nothing differs, so stock stays as it is."
                : `Stock of ${changed.length === 1 ? "1 ingredient" : `${changed.length} ingredients`} will be corrected to match the count.`
            }
            confirmLabel="Approve"
            onConfirm={() => decide(true, "")}
          />
          <RejectDialog
            title={`Reject ${count.reference}?`}
            disabled={review.isPending}
            onReject={(note) => decide(false, note)}
          />
        </div>
      )}
    </div>
  );
}
