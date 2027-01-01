import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { ReceivingPage } from "@/features/receiving/receiving-page";
import { ordersQuery } from "@/features/purchasing/purchasing-service";
import { deliveriesQuery } from "@/features/receiving/receiving-service";
import { subpageHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/stock-receiving/")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(ordersQuery),
      context.queryClient.ensureQueryData(deliveriesQuery),
    ]),
  head: () =>
    subpageHead("Stock receiving", "Check deliveries against the order before accepting them."),
  component: ReceivingPage,
  errorComponent: RouteError,
});
