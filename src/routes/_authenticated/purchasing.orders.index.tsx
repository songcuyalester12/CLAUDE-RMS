import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { OrdersPage } from "@/features/purchasing/orders-page";
import type { DocumentSearch } from "@/features/purchasing/requests-page";
import { ordersQuery } from "@/features/purchasing/purchasing-service";
import { subpageHead } from "@/lib/page-head";
import { idParams, textParams } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/purchasing/orders/")({
  validateSearch: (search: Record<string, unknown>): DocumentSearch => ({
    ...textParams(search, ["q", "status"]),
    ...idParams(search, ["branch"]),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(ordersQuery),
  head: () => subpageHead("Purchase orders", "Approved orders and what still has to arrive."),
  component: Page,
  errorComponent: RouteError,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <OrdersPage
      search={search}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
