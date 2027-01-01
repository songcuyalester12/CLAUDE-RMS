import { createFileRoute, notFound } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { useSuspenseQuery } from "@tanstack/react-query";
import { RecordHeader } from "@/components/shared/record-page";
import { RecipeForm } from "@/features/recipes/recipe-form";
import { RecipeMissing } from "@/features/recipes/recipe-page";
import { recipeQuery, recipesQuery } from "@/features/recipes/recipes-service";
import { kitchenRulesQuery } from "@/features/settings/kitchen-rules-service";
import { isId } from "@/lib/search-params";
export const Route = createFileRoute("/_authenticated/recipe-management/recipes/$recipeId_/edit")({
  loader: async ({ context, params }) => {
    if (!isId(params.recipeId)) throw notFound();
    const record = await context.queryClient.fetchQuery(recipeQuery(params.recipeId));
    if (
      !record ||
      !record.canManage ||
      record.versions.some((v) => v.status === "pending" || (v.status === "draft" && !v.canEdit))
    )
      throw notFound();
    await Promise.all([
      context.queryClient.ensureQueryData(recipesQuery),
      context.queryClient.ensureQueryData(kitchenRulesQuery),
    ]);
  },
  head: () =>
    subpageHead(
      "Revise recipe",
      "Write a new recipe version, keeping the one in use unchanged until approval.",
    ),
  component: Page,
  errorComponent: RouteError,
  notFoundComponent: RecipeMissing,
});
function Page() {
  const { recipeId } = Route.useParams();
  const { data: recipe } = useSuspenseQuery(recipeQuery(recipeId));
  if (!recipe) return <RecipeMissing />;
  const from =
    recipe.versions.find((v) => v.status === "draft") ??
    recipe.versions.find((v) => v.status === "approved") ??
    recipe.versions[0];
  return (
    <div className="space-y-5">
      <RecordHeader
        back={{ to: "/recipe-management", label: "All recipes" }}
        title={from?.status === "draft" ? "Continue the draft" : `Revise ${recipe.subject}`}
      />
      <RecipeForm recipe={recipe} from={from} />
    </div>
  );
}
