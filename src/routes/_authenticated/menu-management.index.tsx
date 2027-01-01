import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { MenuPage } from "@/features/menu/menu-page";
import type { MenuSearch } from "@/features/menu/menu-page";
import { menuQuery } from "@/features/menu/menu-service";
import { idParams, textParams } from "@/lib/search-params";
export const Route = createFileRoute("/_authenticated/menu-management/")({
  validateSearch: (search: Record<string, unknown>): MenuSearch => ({
    ...textParams(search, ["q", "category", "status"]),
    ...idParams(search, ["branch"]),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(menuQuery),
  head: () => subpageHead("Menu items", "Items, sizes, prices and availability per branch."),
  component: Page,
  errorComponent: RouteError,
});
function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <MenuPage
      search={search}
      onSearchChange={(next) =>
        void navigate({ to: ".", search: next, replace: true, resetScroll: false })
      }
    />
  );
}
