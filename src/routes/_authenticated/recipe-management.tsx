import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { RecipesLayout } from "@/features/recipes/recipes-layout";
import { menuQuery } from "@/features/menu/menu-service";
import { ingredientsQuery, locationsQuery } from "@/features/inventory/inventory-service";
export const Route = createFileRoute("/_authenticated/recipe-management")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(menuQuery),
      context.queryClient.ensureQueryData(locationsQuery),
      context.queryClient.ensureQueryData(ingredientsQuery),
    ]),
  head: () => moduleHead("recipe-management"),
  component: RecipesLayout,
  errorComponent: RouteError,
  notFoundComponent: () => <p>This page was not found.</p>,
});
