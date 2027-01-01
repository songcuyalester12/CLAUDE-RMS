import { useSuspenseQuery } from "@tanstack/react-query";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordStatus } from "@/components/shared/record-status";
import { useBranches } from "@/features/inventory/use-branches";
import { formatDateTime } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { approvalsQuery, type PendingApproval } from "./purchasing-service";
import { RecordLink } from "./record-link";

const kinds: Record<PendingApproval["kind"], string> = {
  request: "Purchase request",
  order: "Purchase order",
  delivery: "Delivery with a discrepancy",
  payment: "Supplier payment",
};

export function PurchaseApprovalsPage() {
  const { data: waiting } = useSuspenseQuery(approvalsQuery);
  const mine = waiting.filter((item) => item.canReview);
  const others = waiting.filter((item) => !item.canReview);
  return (
    <div className="max-w-5xl space-y-8">
      <PageIntro
        title="Approvals"
        description="Requests, orders, deliveries and payments that wait for a decision."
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

function ApprovalList({ items }: { items: PendingApproval[] }) {
  const { labelOf, options } = useBranches();
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {items.map((item) => {
        const row = {
          title: `${kinds[item.kind]}: ${item.title}`,
          details: [
            item.reference,
            options.length > 1 && labelOf(item.branchId),
            item.madeBy,
            formatDateTime(item.madeAt),
          ],
          amount: item.amount === null ? null : pesoExact(item.amount),
          status: <RecordStatus label="Waiting for approval" tone="waiting" />,
        };
        return (
          <li key={item.id}>
            {item.kind === "request" ? (
              <RecordLink
                to="/purchasing/requests/$requestId"
                params={{ requestId: item.id }}
                {...row}
              />
            ) : item.kind === "order" ? (
              <RecordLink to="/purchasing/orders/$orderId" params={{ orderId: item.id }} {...row} />
            ) : item.kind === "delivery" ? (
              <RecordLink
                to="/stock-receiving/deliveries/$deliveryId"
                params={{ deliveryId: item.id }}
                {...row}
              />
            ) : (
              <RecordLink to="/suppliers/payments" {...row} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
