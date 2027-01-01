import { useSuspenseQuery } from "@tanstack/react-query";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordStatus } from "@/components/shared/record-status";
import { useBranches } from "@/features/inventory/use-branches";
import { formatDay, manilaToday } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { ordersQuery } from "./purchasing-service";
import { RecordLink } from "./record-link";
import { DocumentFilters, type DocumentSearch } from "./requests-page";
import { orderLook } from "./statuses";

const statuses = [
  { value: "all", label: "All" },
  { value: "pending", label: "Waiting for approval" },
  { value: "approved", label: "Waiting for delivery" },
  { value: "late", label: "Late" },
  { value: "completed", label: "Completed" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
];

export function OrdersPage({
  search,
  onSearchChange,
}: {
  search: DocumentSearch;
  onSearchChange: (search: DocumentSearch) => void;
}) {
  const { labelOf, options: branches } = useBranches();
  const { data: orders } = useSuspenseQuery(ordersQuery);
  const today = manilaToday();
  const text = (search.q ?? "").trim().toLowerCase();
  const shown = orders.filter((item) => {
    const late = item.status === "approved" && item.expectedDate < today;
    return (
      (!search.branch || item.branchId === search.branch) &&
      (!search.status || (search.status === "late" ? late : item.status === search.status)) &&
      (!text ||
        `${item.reference} ${item.supplier} ${item.items.join(" ")}`.toLowerCase().includes(text))
    );
  });

  return (
    <div className="space-y-5">
      <PageIntro
        title="Purchase orders"
        description="Open an approved request to create a purchase order."
      />
      <DocumentFilters
        search={search}
        onSearchChange={onSearchChange}
        statuses={statuses}
        branches={branches}
      />
      {shown.length === 0 ? (
        <EmptyNote>
          {orders.length === 0 ? "No purchase orders yet." : "No order matches."}
        </EmptyNote>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {shown.map((item) => (
            <li key={item.id}>
              <RecordLink
                to="/purchasing/orders/$orderId"
                params={{ orderId: item.id }}
                title={`${item.supplier}: ${item.items.join(", ")}`}
                details={[
                  item.reference,
                  branches.length > 1 && labelOf(item.branchId),
                  item.status === "approved" && item.expectedDate < today
                    ? `Late, was due ${formatDay(item.expectedDate)}`
                    : `Delivery ${formatDay(item.expectedDate)}`,
                ]}
                amount={item.total === null ? null : pesoExact(item.total)}
                status={<RecordStatus {...orderLook(item.status, item.hasDeliveries)} />}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
