import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { RecipesPage } from "@/features/recipes/recipes-page";
import type { RecipeSearch } from "@/features/recipes/recipes-page";
import { recipesQuery } from "@/features/recipes/recipes-service";
import { idParams, textParams } from "@/lib/search-params";
export const Route = createFileRoute("/_authenticated/recipe-management/")({
  validateSearch: (search: Record<string, unknown>): RecipeSearch => ({
    ...textParams(search, ["q", "kind"]),
    ...idParams(search, ["restaurant"]),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(recipesQuery),
  head: () =>
    subpageHead("Recipes", "Standard ingredients and quantities for menu and prepared items."),
  component: Page,
  errorComponent: RouteError,
});
function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <RecipesPage
      search={search}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
