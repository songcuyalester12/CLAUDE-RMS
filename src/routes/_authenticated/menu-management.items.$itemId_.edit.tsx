import { createFileRoute, notFound } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { useSuspenseQuery } from "@tanstack/react-query";
import { RecordHeader } from "@/components/shared/record-page";
import { ItemForm } from "@/features/menu/item-form";
import { ItemMissing } from "@/features/menu/item-page";
import { menuQuery } from "@/features/menu/menu-service";
import { isId } from "@/lib/search-params";
export const Route = createFileRoute("/_authenticated/menu-management/items/$itemId_/edit")({
  loader: async ({ context, params }) => {
    if (!isId(params.itemId)) throw notFound();
    const menu = await context.queryClient.fetchQuery(menuQuery);
    if (!menu.items.some((item) => item.id === params.itemId)) throw notFound();
  },
  head: () =>
    subpageHead(
      "Edit menu item",
      "Change the sizes, description, photo and availability of an item.",
    ),
  component: Page,
  errorComponent: RouteError,
  notFoundComponent: ItemMissing,
});
function Page() {
  const { itemId } = Route.useParams();
  const navigate = Route.useNavigate();
  const { data: menu } = useSuspenseQuery(menuQuery);
  const item = menu.items.find((entry) => entry.id === itemId);
  if (!item) return <ItemMissing />;
  return (
    <div className="space-y-5">
      <RecordHeader
        back={{ to: "/menu-management", label: "All menu items" }}
        title={`Edit ${item.name}`}
      />
      <ItemForm
        item={item}
        onSaved={(id) =>
          void navigate({ to: "/menu-management/items/$itemId", params: { itemId: id } })
        }
      />
    </div>
  );
}
