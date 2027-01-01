import { useSuspenseQuery } from "@tanstack/react-query";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordStatus } from "@/components/shared/record-status";
import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { RecordLink } from "@/features/purchasing/record-link";
import { formatDateTime } from "@/lib/dates";
import { recipeApprovalsQuery, type RecipeApproval } from "./recipes-service";

export function RecipeApprovalsPage() {
  const { data: waiting } = useSuspenseQuery(recipeApprovalsQuery);
  const mine = waiting.filter((item) => item.canReview);
  const others = waiting.filter((item) => !item.canReview);
  return (
    <div className="max-w-5xl space-y-8">
      <PageIntro
        title="Approvals"
        description="Recipes and batches that wait for a decision. Nobody approves their own."
      />
      <section aria-labelledby="mine" className="space-y-3">
        <h2 id="mine" className="text-lg font-semibold">
          Waiting for you
        </h2>
        {mine.length === 0 ? (
          <EmptyNote>Nothing is waiting for you.</EmptyNote>
        ) : (
          <ApprovalList items={mine} />
        )}
      </section>
      {others.length > 0 && (
        <section aria-labelledby="others" className="space-y-3">
          <h2 id="others" className="text-lg font-semibold">
            Waiting for someone else
          </h2>
          <ApprovalList items={others} />
        </section>
      )}
    </div>
  );
}

function ApprovalList({ items }: { items: readonly RecipeApproval[] }) {
  const { access } = useAccess();
  const { labelOf, options } = useBranches();
  const place = (item: RecipeApproval) =>
    options.length > 1 &&
    (item.branchId
      ? labelOf(item.branchId)
      : access.branches.find((branch) => branch.restaurantId === item.restaurantId)
          ?.restaurantName);
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {items.map((item) => {
        const row = {
          title: `${item.kind === "recipe" ? "Recipe" : "Batch"}: ${item.title}`,
          details: [
            item.reference,
            place(item),
            item.note,
            item.madeBy,
            formatDateTime(item.madeAt),
          ],
          status: <RecordStatus label="Waiting for approval" tone="waiting" />,
        };
        return (
          <li key={item.decisionId}>
            {item.kind === "recipe" ? (
              <RecordLink
                to="/recipe-management/recipes/$recipeId"
                params={{ recipeId: item.id }}
                {...row}
              />
            ) : (
              <RecordLink
                to="/recipe-management/batches/$batchId"
                params={{ batchId: item.id }}
                {...row}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
