import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { RecordHeader } from "@/components/shared/record-page";
import { RecipeForm } from "@/features/recipes/recipe-form";
import { recipesQuery } from "@/features/recipes/recipes-service";
import { kitchenRulesQuery } from "@/features/settings/kitchen-rules-service";
import { idParams } from "@/lib/search-params";
export const Route = createFileRoute("/_authenticated/recipe-management/new")({
  validateSearch: (search: Record<string, unknown>): { item?: string; output?: string } =>
    idParams(search, ["item", "output"]),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(recipesQuery),
      context.queryClient.ensureQueryData(kitchenRulesQuery),
    ]),
  head: () => subpageHead("New recipe", "Write a standard recipe for a menu or prepared item."),
  component: Page,
  errorComponent: RouteError,
});
function Page() {
  const { item, output } = Route.useSearch();
  return (
    <div className="space-y-5">
      <RecordHeader back={{ to: "/recipe-management", label: "All recipes" }} title="New recipe" />
      <RecipeForm start={{ ...(item && { itemId: item }), ...(output && { outputId: output }) }} />
    </div>
  );
}
