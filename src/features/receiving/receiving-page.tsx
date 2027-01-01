import { useSuspenseQuery } from "@tanstack/react-query";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordStatus } from "@/components/shared/record-status";
import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { ordersQuery, type OrderSummary } from "@/features/purchasing/purchasing-service";
import { RecordLink } from "@/features/purchasing/record-link";
import { orderLook } from "@/features/purchasing/statuses";
import { formatDateTime, formatDay, manilaToday } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { deliveriesQuery } from "./receiving-service";
import { deliveryLook } from "./statuses";

export function ReceivingPage() {
  const { can } = useAccess();
  const { labelOf, options: branches } = useBranches();
  const { data: orders } = useSuspenseQuery(ordersQuery);
  const { data: deliveries } = useSuspenseQuery(deliveriesQuery);
  const today = manilaToday();
  const open = orders
    .filter((order) => order.status === "approved")
    .sort((a, b) => a.expectedDate.localeCompare(b.expectedDate));

  const row = (order: OrderSummary) => ({
    title: `${order.supplier}: ${order.items.join(", ")}`,
    details: [
      order.reference,
      branches.length > 1 && labelOf(order.branchId),
      order.expectedDate < today
        ? `Late, was due ${formatDay(order.expectedDate)}`
        : order.expectedDate === today
          ? "Due today"
          : `Due ${formatDay(order.expectedDate)}`,
      order.deliveryWaiting && "A delivery waits for approval",
    ],
    status: <RecordStatus {...orderLook(order.status, order.hasDeliveries)} />,
  });

  return (
    <div className="max-w-5xl space-y-8">
      <PageIntro
        title="Stock receiving"
        description="Count and weigh every delivery against its order before accepting it."
      />
      <section aria-labelledby="open-orders" className="space-y-3">
        <h2 id="open-orders" className="text-lg font-semibold">
          Orders to receive
        </h2>
        {open.length === 0 ? (
          <EmptyNote>No approved order is waiting for delivery.</EmptyNote>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {open.map((order) => (
              <li key={order.id}>
                {can("receiving.record") ? (
                  <RecordLink
                    to="/stock-receiving/receive/$orderId"
                    params={{ orderId: order.id }}
                    {...row(order)}
                  />
                ) : (
                  <RecordLink
                    to="/purchasing/orders/$orderId"
                    params={{ orderId: order.id }}
                    {...row(order)}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="deliveries" className="space-y-3">
        <h2 id="deliveries" className="text-lg font-semibold">
          Recorded deliveries
        </h2>
        {deliveries.length === 0 ? (
          <EmptyNote>No deliveries yet.</EmptyNote>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {deliveries.map((item) => (
              <li key={item.id}>
                <RecordLink
                  to="/stock-receiving/deliveries/$deliveryId"
                  params={{ deliveryId: item.id }}
                  title={`${item.supplier}, document ${item.documentNo}`}
                  details={[
                    item.reference,
                    item.orderReference,
                    branches.length > 1 && labelOf(item.branchId),
                    item.receivedBy,
                    formatDateTime(item.receivedAt),
                    item.issues.length > 0 &&
                      `${item.issues.length} ${item.issues.length === 1 ? "discrepancy" : "discrepancies"}`,
                  ]}
                  amount={item.total === null ? null : pesoExact(item.total)}
                  status={<RecordStatus {...deliveryLook(item.status)} />}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
