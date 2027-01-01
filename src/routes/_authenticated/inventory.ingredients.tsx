import { createFileRoute } from "@tanstack/react-router";

import { IngredientsPage, type IngredientSearch } from "@/features/inventory/ingredients-page";
import { subpageHead } from "@/lib/page-head";
import { textParams } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/inventory/ingredients")({
  validateSearch: (search: Record<string, unknown>): IngredientSearch =>
    textParams(search, ["q", "category", "restaurant", "show"]),
  head: () => subpageHead("Ingredients", "Every ingredient, its units, minimum stock and storage."),
  component: Page,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <IngredientsPage
      search={search}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
