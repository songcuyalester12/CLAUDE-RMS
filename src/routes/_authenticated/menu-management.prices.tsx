import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { PricesPage } from "@/features/menu/prices-page";
import { pricesQuery } from "@/features/menu/menu-service";
export const Route = createFileRoute("/_authenticated/menu-management/prices")({
  loader: ({ context }) => context.queryClient.ensureQueryData(pricesQuery(null)),
  head: () => subpageHead("Price changes", "Approval and history of selling price changes."),
  component: PricesPage,
  errorComponent: RouteError,
});
