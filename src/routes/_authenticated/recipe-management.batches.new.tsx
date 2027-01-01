import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { BatchFormPage } from "@/features/recipes/batch-form-page";
import { recipesQuery } from "@/features/recipes/recipes-service";
import { idParams } from "@/lib/search-params";
export const Route = createFileRoute("/_authenticated/recipe-management/batches/new")({
  validateSearch: (search: Record<string, unknown>): { recipe?: string } =>
    idParams(search, ["recipe"]),
  loader: ({ context }) => context.queryClient.ensureQueryData(recipesQuery),
  head: () => subpageHead("Record a batch", "Record ingredients used and the quantity made."),
  component: Page,
  errorComponent: RouteError,
});
function Page() {
  return <BatchFormPage recipeId={Route.useSearch().recipe} />;
}
