import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { MenuLayout } from "@/features/menu/menu-layout";
import { menuQuery } from "@/features/menu/menu-service";
import { ingredientsQuery, locationsQuery } from "@/features/inventory/inventory-service";
export const Route = createFileRoute("/_authenticated/menu-management")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(menuQuery),
      context.queryClient.ensureQueryData(locationsQuery),
    ]),
  head: () => moduleHead("menu-management"),
  component: MenuLayout,
  errorComponent: RouteError,
  notFoundComponent: () => <p>This page was not found.</p>,
});
