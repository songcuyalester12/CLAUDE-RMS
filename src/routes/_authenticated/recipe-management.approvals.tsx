import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { RecipeApprovalsPage } from "@/features/recipes/approvals-page";
import { recipeApprovalsQuery } from "@/features/recipes/recipes-service";
export const Route = createFileRoute("/_authenticated/recipe-management/approvals")({
  loader: ({ context }) => context.queryClient.ensureQueryData(recipeApprovalsQuery),
  head: () => subpageHead("Recipe approvals", "Recipes and batches waiting for approval."),
  component: RecipeApprovalsPage,
  errorComponent: RouteError,
});
