import { createFileRoute, notFound } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { DeliveryMissing, DeliveryPage } from "@/features/receiving/delivery-page";
import { deliveryQuery } from "@/features/receiving/receiving-service";
import { subpageHead } from "@/lib/page-head";
import { isId } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/stock-receiving/deliveries/$deliveryId")({
  loader: async ({ context, params }) => {
    if (!isId(params.deliveryId)) throw notFound();
    // Always fresh: forms copy these values when they open.
    const record = await context.queryClient.fetchQuery(deliveryQuery(params.deliveryId));
    if (!record) throw notFound();
  },
  head: () => subpageHead("Delivery", "What arrived, what was accepted and what it costs."),
  component: Page,
  errorComponent: RouteError,
  notFoundComponent: DeliveryMissing,
});

function Page() {
  const { deliveryId } = Route.useParams();
  return <DeliveryPage id={deliveryId} />;
}
