import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { DecisionButtons, ReasonDialog } from "@/components/shared/decision-buttons";
import { Panel } from "@/components/shared/panel";
import { Facts, RecordHeader, RecordMissing } from "@/components/shared/record-page";
import { RecordStatus } from "@/components/shared/record-status";
import { RecordTable, type RecordColumn } from "@/components/shared/record-table";
import { Button } from "@/components/ui/button";
import { useBranches } from "@/features/inventory/use-branches";
import { useRecordAction } from "@/lib/database";
import { formatDateTime, formatDay } from "@/lib/dates";
import { exactQuantity, percent, pesoExact, signedQuantity, unitCost } from "@/lib/format";
import { batchQuery, reverseBatch, reviewBatch, type Batch } from "./recipes-service";
import { batchIssueText, batchLook, yieldPct } from "./statuses";

const back = { to: "/recipe-management/batches", label: "All batches" } as const;

export function BatchMissing() {
  return <RecordMissing what="Batch" back={back} />;
}

const rounded = (value: number) => Math.round(value * 10_000) / 10_000;

export function BatchPage({ id }: { id: string }) {
  const { data: batch } = useSuspenseQuery(batchQuery(id));
  const { labelOf } = useBranches();
  const review = useRecordAction(reviewBatch);
  const reverse = useRecordAction(reverseBatch);
  if (!batch) return <BatchMissing />;

  const difference = rounded(batch.actual - batch.expected);
  const columns: RecordColumn<Batch["lines"][number]>[] = [
    {
      header: "Ingredient",
      wide: true,
      cell: (line) => <span className="font-medium">{line.name}</span>,
    },
    {
      header: "Recipe says",
      numeric: true,
      cell: (line) => exactQuantity(line.expected, line.unit),
    },
    { header: "Used", numeric: true, cell: (line) => exactQuantity(line.used, line.unit) },
    {
      header: "Difference",
      numeric: true,
      cell: (line) =>
        line.used === line.expected
          ? "None"
          : signedQuantity(rounded(line.used - line.expected), line.unit),
    },
    { header: "Taken from", cell: (line) => line.location ?? "Not used" },
    ...(batch.cost !== null
      ? [
          {
            header: "Cost",
            numeric: true,
            cell: (line: Batch["lines"][number]) =>
              line.unitCost === null ? "None" : pesoExact(line.used * line.unitCost),
          },
        ]
      : []),
  ];

  return (
    <div className="max-w-6xl space-y-5">
      <RecordHeader
        back={back}
        title={`${batch.item}, ${batch.reference}`}
        status={<RecordStatus {...batchLook(batch.status)} />}
        actions={
          <>
            {batch.canReview && (
              <DecisionButtons
                id={batch.id}
                reference={batch.reference}
                review={review}
                rejectNote="Stock does not change. Record the batch again with the right quantities."
              />
            )}
            {batch.canReverse && (
              <ReasonDialog
                title={`Reverse ${batch.reference}?`}
                description="The finished item leaves stock and its ingredients return. This works only while the finished item is still there."
                confirmLabel="Reverse batch"
                trigger={
                  <Button variant="ghost" className="h-11 text-destructive hover:text-destructive">
                    Reverse batch
                  </Button>
                }
                onConfirm={async (reason) => {
                  await reverse.mutateAsync({ id: batch.id, reason });
                  toast.success(`${batch.reference} was reversed.`);
                }}
              />
            )}
          </>
        }
      >
        <p>
          {labelOf(batch.branchId)}. Made by {batch.producedBy}, {formatDateTime(batch.producedAt)}
        </p>
      </RecordHeader>

      {batch.issues.length > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-warning bg-card p-4">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
          <div>
            <p className="font-medium">This batch differs from its recipe</p>
            <ul className="mt-1 space-y-1 text-sm">
              {batch.issues.map((issue) => (
                <li key={`${issue.code}-${issue.item}`}>{batchIssueText(issue)}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <Panel title="Production">
        <Facts
          facts={[
            { label: "Expected", value: exactQuantity(batch.expected, batch.unit) },
            { label: "Actually made", value: exactQuantity(batch.actual, batch.unit) },
            {
              label: "Difference",
              value: difference === 0 ? "None" : signedQuantity(difference, batch.unit),
            },
            {
              label: "Production yield",
              value: percent(yieldPct(batch.actual, batch.expected)),
            },
            { label: "Batches made", value: batch.batches },
            {
              label: "Recipe",
              value: (
                <Link
                  to="/recipe-management/recipes/$recipeId"
                  params={{ recipeId: batch.recipeId }}
                  className="underline underline-offset-4"
                >
                  {batch.recipeReference}, version {batch.version}
                </Link>
              ),
            },
            { label: "Kept in", value: batch.location },
            batch.expiryDate !== null && {
              label: "Use before",
              value: formatDay(batch.expiryDate),
            },
            batch.movement !== null && { label: "Stock entry", value: batch.movement },
            batch.remarks !== null && { label: "Remarks", value: batch.remarks },
            batch.cost !== null && { label: "Cost of ingredients", value: pesoExact(batch.cost) },
            batch.cost !== null && {
              label: "Cost of the finished item",
              value: unitCost(batch.cost / batch.actual, batch.unit),
            },
            batch.cost !== null &&
              batch.servingBase !== null &&
              batch.servingSize !== null &&
              batch.servingUnit !== null && {
                label: `Cost per serving of ${exactQuantity(batch.servingSize, batch.servingUnit)}`,
                value: pesoExact((batch.cost / batch.actual) * batch.servingBase),
              },
            batch.reviewedBy !== null &&
              batch.reviewedAt !== null && {
                label: batch.status === "rejected" ? "Rejected by" : "Approved by",
                value: `${batch.reviewedBy}, ${formatDateTime(batch.reviewedAt)}${batch.reviewNote ? `. ${batch.reviewNote}` : ""}`,
              },
            batch.reversedBy !== null &&
              batch.reversedAt !== null && {
                label: "Reversed by",
                value: `${batch.reversedBy}, ${formatDateTime(batch.reversedAt)}. ${batch.reversalReason ?? ""}`,
              },
          ]}
        />
      </Panel>
      <RecordTable
        caption="Ingredients used"
        columns={columns}
        rows={batch.lines}
        rowKey={(line) => line.ingredientId}
      />
    </div>
  );
}
