import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { FoodCostOverview } from "@/features/costing/overview-page";
import { costEventsQuery } from "@/features/costing/costing-service";
import { recipesQuery } from "@/features/recipes/recipes-service";
import { menuCostsQuery } from "@/features/costing/costing-service";
import { resolveRange, type DashboardSearch } from "@/lib/date-range";
import type { CostSearch } from "@/features/costing/cost-filters";
import { manilaToday, shiftMonth } from "@/lib/dates";
import { idParams, textParams } from "@/lib/search-params";
export const Route = createFileRoute("/_authenticated/food-costing/")({
  validateSearch: (search: Record<string, unknown>): CostSearch => ({
    ...textParams(search, ["range", "from", "to", "category"]),
    ...idParams(search, ["branch", "restaurant"]),
  }),
  loaderDeps: ({ search }) => ({ search }),
  loader: async ({ context, deps }) => {
    const today = manilaToday();
    const range = resolveRange(deps.search, today, shiftMonth(today, -24));
    await Promise.all([
      context.queryClient.ensureQueryData(
        costEventsQuery(deps.search.branch ?? null, range.from, range.to),
      ),
      context.queryClient.ensureQueryData(recipesQuery),
      context.queryClient.ensureQueryData(menuCostsQuery),
    ]);
    return { range };
  },
  head: () =>
    subpageHead(
      "Food cost overview",
      "Food costs, profitable items, price changes, batches and portion discrepancies.",
    ),
  component: Page,
  errorComponent: RouteError,
});
function Page() {
  const search = Route.useSearch();
  const { range } = Route.useLoaderData();
  const navigate = Route.useNavigate();
  return (
    <FoodCostOverview
      search={search}
      range={range}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
