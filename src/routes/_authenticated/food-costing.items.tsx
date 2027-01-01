import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { ItemCostsPage } from "@/features/costing/item-costs-page";
import { menuCostsQuery } from "@/features/costing/costing-service";
import type { CostSearch } from "@/features/costing/cost-filters";
import { idParams, textParams } from "@/lib/search-params";
export const Route = createFileRoute("/_authenticated/food-costing/items")({
  validateSearch: (search: Record<string, unknown>): CostSearch => ({
    ...textParams(search, ["q", "show", "category"]),
    ...idParams(search, ["branch", "restaurant"]),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(menuCostsQuery),
  head: () =>
    subpageHead(
      "Item costs",
      "Current food and packaging cost, profit and recommended price of every item.",
    ),
  component: Page,
  errorComponent: RouteError,
});
function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <ItemCostsPage
      search={search}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
