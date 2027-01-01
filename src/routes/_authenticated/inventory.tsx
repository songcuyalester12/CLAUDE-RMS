import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { InventoryLayout } from "@/features/inventory/inventory-layout";
import { ingredientsQuery, locationsQuery } from "@/features/inventory/inventory-service";
import { moduleHead } from "@/lib/page-head";

// Every inventory page needs the storage locations and ingredients, so they load once here.
export const Route = createFileRoute("/_authenticated/inventory")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(locationsQuery),
      context.queryClient.ensureQueryData(ingredientsQuery),
    ]),
  head: () => moduleHead("inventory"),
  component: InventoryLayout,
  errorComponent: RouteError,
  notFoundComponent: () => <p>This page was not found.</p>,
});
