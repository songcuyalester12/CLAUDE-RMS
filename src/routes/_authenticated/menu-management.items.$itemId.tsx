import { createFileRoute, notFound } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { ItemPage, ItemMissing } from "@/features/menu/item-page";
import { menuQuery } from "@/features/menu/menu-service";
import { isId } from "@/lib/search-params";
import { pricesQuery, itemHistoryQuery } from "@/features/menu/menu-service";
import { menuCostsQuery } from "@/features/costing/costing-service";
export const Route = createFileRoute("/_authenticated/menu-management/items/$itemId")({
  loader: async ({ context, params }) => {
    if (!isId(params.itemId)) throw notFound();
    const menu = await context.queryClient.fetchQuery(menuQuery);
    if (!menu.items.some((item) => item.id === params.itemId)) throw notFound();
    await Promise.all([
      context.queryClient.fetchQuery(pricesQuery(params.itemId)),
      context.queryClient.fetchQuery(itemHistoryQuery(params.itemId)),
      context.queryClient.ensureQueryData(menuCostsQuery),
    ]);
  },
  head: () => subpageHead("Menu item", "Prices, cost, recipe and availability of a menu item."),
  component: Page,
  errorComponent: RouteError,
  notFoundComponent: ItemMissing,
});
function Page() {
  const { itemId } = Route.useParams();
  return <ItemPage id={itemId} />;
}
