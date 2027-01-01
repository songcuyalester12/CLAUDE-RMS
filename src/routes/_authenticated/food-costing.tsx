import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { CostingLayout } from "@/features/costing/costing-layout";
import { menuQuery } from "@/features/menu/menu-service";
import { ingredientsQuery, locationsQuery } from "@/features/inventory/inventory-service";
export const Route = createFileRoute("/_authenticated/food-costing")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(menuQuery),
      context.queryClient.ensureQueryData(locationsQuery),
    ]),
  head: () => moduleHead("food-costing"),
  component: CostingLayout,
  errorComponent: RouteError,
  notFoundComponent: () => <p>This page was not found.</p>,
});
