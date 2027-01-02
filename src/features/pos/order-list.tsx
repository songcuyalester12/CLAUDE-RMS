/** The rows of the Orders tab and the Cancelled tab. */
import { EmptyNote } from "@/components/shared/page-intro";
import { formatDateTime } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { orderPlace, type OrderSummary } from "./pos-service";

export function OrderList({
  orders,
  empty,
  onOpen,
}: {
  orders: readonly OrderSummary[];
  empty: string;
  onOpen: (id: string) => void;
}) {
  if (orders.length === 0) return <EmptyNote>{empty}</EmptyNote>;
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {orders.map((order) => {
        const cancelled = order.status === "cancelled";
        return (
          <li key={order.id}>
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-muted"
              onClick={() => onOpen(order.id)}
            >
              <span>
                <span className="font-medium">{orderPlace(order)}</span>
                <span className="block text-sm text-muted-foreground">
                  {order.reference}
                  {!cancelled && `, ${order.count} ${order.count === 1 ? "dish" : "dishes"}`}
                  {order.unsent > 0 && `, ${order.unsent} not yet sent`}
                  {order.status === "open" && order.ready > 0 && `, ${order.ready} ready`}
                  {order.paidAt && `, paid ${formatDateTime(order.paidAt)}`}
                  {order.refund > 0 && `, to return ${pesoExact(order.refund)}`}
                </span>
                {(cancelled || order.cancelWaiting) && order.cancelReason && (
                  <span className="block text-sm">Reason: {order.cancelReason}</span>
                )}
              </span>
              <span
                className={
                  order.cancelWaiting
                    ? "text-sm font-semibold text-warning"
                    : "text-sm font-medium capitalize"
                }
              >
                {order.cancelWaiting ? "Waiting for manager" : order.status}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
