import { createFileRoute, notFound } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { orderQuery } from "@/features/purchasing/purchasing-service";
import { ReceiveMissing, ReceivePage } from "@/features/receiving/receive-page";
import { subpageHead } from "@/lib/page-head";
import { isId } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/stock-receiving/receive/$orderId")({
  loader: async ({ context, params }) => {
    if (!isId(params.orderId)) throw notFound();
    // Always fresh: forms copy these values when they open.
    const record = await context.queryClient.fetchQuery(orderQuery(params.orderId));
    if (!record) throw notFound();
  },
  head: () => subpageHead("Receive a delivery", "Count and check a delivery against its order."),
  component: Page,
  errorComponent: RouteError,
  notFoundComponent: ReceiveMissing,
});

function Page() {
  const { orderId } = Route.useParams();
  return <ReceivePage orderId={orderId} />;
}
