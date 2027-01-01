import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { CategoriesPage } from "@/features/menu/categories-page";
import { menuQuery } from "@/features/menu/menu-service";
export const Route = createFileRoute("/_authenticated/menu-management/categories")({
  loader: ({ context }) => context.queryClient.ensureQueryData(menuQuery),
  head: () => subpageHead("Categories", "Groups of menu items per restaurant."),
  component: CategoriesPage,
  errorComponent: RouteError,
});
