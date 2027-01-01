import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { ingredientsQuery, locationsQuery } from "@/features/inventory/inventory-service";
import { SuppliersLayout } from "@/features/suppliers/suppliers-layout";
import { moduleHead } from "@/lib/page-head";

// Every page here names ingredients and storage locations, so they load once.
export const Route = createFileRoute("/_authenticated/suppliers")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(locationsQuery),
      context.queryClient.ensureQueryData(ingredientsQuery),
    ]),
  head: () => moduleHead("suppliers"),
  component: SuppliersLayout,
  errorComponent: RouteError,
  notFoundComponent: () => <p>This page was not found.</p>,
});
