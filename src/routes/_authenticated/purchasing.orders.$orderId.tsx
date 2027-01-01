import { createFileRoute, notFound } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { OrderMissing, OrderPage } from "@/features/purchasing/order-page";
import { orderQuery } from "@/features/purchasing/purchasing-service";
import { suppliersQuery } from "@/features/suppliers/suppliers-service";
import { subpageHead } from "@/lib/page-head";
import { isId } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/purchasing/orders/$orderId")({
  validateSearch: (search: Record<string, unknown>): { edit?: boolean } =>
    search["edit"] === true ? { edit: true } : {},
  loader: async ({ context, params }) => {
    if (!isId(params.orderId)) throw notFound();
    const [order] = await Promise.all([
      context.queryClient.fetchQuery(orderQuery(params.orderId)),
      context.queryClient.ensureQueryData(suppliersQuery),
    ]);
    if (!order) throw notFound();
  },
  head: () => subpageHead("Purchase order", "Items, prices, deliveries and approval of one order."),
  component: Page,
  errorComponent: RouteError,
  notFoundComponent: OrderMissing,
});

function Page() {
  const { orderId } = Route.useParams();
  const { edit = false } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <OrderPage
      id={orderId}
      editing={edit}
      onEdit={(editing) => void navigate({ to: ".", search: editing ? { edit: true } : {} })}
    />
  );
}
