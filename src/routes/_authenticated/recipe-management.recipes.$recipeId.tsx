import { createFileRoute, notFound } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { RecipePage, RecipeMissing } from "@/features/recipes/recipe-page";
import { recipeQuery } from "@/features/recipes/recipes-service";
import { isId } from "@/lib/search-params";

export const Route = createFileRoute("/_authenticated/recipe-management/recipes/$recipeId")({
  loader: async ({ context, params }) => {
    if (!isId(params.recipeId)) throw notFound();
    const record = await context.queryClient.fetchQuery(recipeQuery(params.recipeId));
    if (!record) throw notFound();
  },
  head: () =>
    subpageHead("Recipe", "Standard quantities, instructions, approval and previous versions."),
  component: Page,
  errorComponent: RouteError,
  notFoundComponent: RecipeMissing,
});
function Page() {
  const { recipeId } = Route.useParams();
  return <RecipePage id={recipeId} />;
}
