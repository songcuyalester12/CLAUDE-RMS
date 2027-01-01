import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { ingredientsQuery, locationsQuery } from "@/features/inventory/inventory-service";
import { PurchasingLayout } from "@/features/purchasing/purchasing-layout";
import { moduleHead } from "@/lib/page-head";

// Every page here names ingredients and storage locations, so they load once.
export const Route = createFileRoute("/_authenticated/purchasing")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(locationsQuery),
      context.queryClient.ensureQueryData(ingredientsQuery),
    ]),
  head: () => moduleHead("purchasing"),
  component: PurchasingLayout,
  errorComponent: RouteError,
  notFoundComponent: () => <p>This page was not found.</p>,
});
