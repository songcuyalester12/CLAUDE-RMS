import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { PortionsPage } from "@/features/recipes/portions-page";
import { portionsQuery } from "@/features/recipes/recipes-service";
import { recipesQuery } from "@/features/recipes/recipes-service";
import { menuCostsQuery } from "@/features/costing/costing-service";
import { resolveRange, type DashboardSearch } from "@/lib/date-range";
import type { CostSearch } from "@/features/costing/cost-filters";
import { manilaToday, shiftMonth } from "@/lib/dates";
import { idParams, textParams } from "@/lib/search-params";
export const Route = createFileRoute("/_authenticated/recipe-management/portions")({
  validateSearch: (search: Record<string, unknown>): DashboardSearch => ({
    ...textParams(search, ["range", "from", "to", "category"]),
    ...idParams(search, ["branch", "restaurant"]),
  }),
  loaderDeps: ({ search }) => ({ search }),
  loader: async ({ context, deps }) => {
    const today = manilaToday();
    const range = resolveRange(deps.search, today, shiftMonth(today, -24));
    await Promise.all([
      context.queryClient.ensureQueryData(
        portionsQuery(deps.search.branch ?? null, range.from, range.to),
      ),
      context.queryClient.ensureQueryData(recipesQuery),
    ]);
    return { range };
  },
  head: () => subpageHead("Portion checks", "Compare measured portions with the approved recipe."),
  component: Page,
  errorComponent: RouteError,
});
function Page() {
  const search = Route.useSearch();
  const { range } = Route.useLoaderData();
  const navigate = Route.useNavigate();
  return (
    <PortionsPage
      search={search}
      range={range}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
