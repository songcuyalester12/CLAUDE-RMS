import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/shared/route-error";
import { moduleHead, subpageHead } from "@/lib/page-head";
import { RecordHeader } from "@/components/shared/record-page";
import { ItemForm } from "@/features/menu/item-form";
export const Route = createFileRoute("/_authenticated/menu-management/items/new")({
  head: () => subpageHead("New menu item", "Add a dish, add-on or combo to the menu."),
  component: Page,
  errorComponent: RouteError,
});
function Page() {
  const navigate = Route.useNavigate();
  return (
    <div className="space-y-5">
      <RecordHeader
        back={{ to: "/menu-management", label: "All menu items" }}
        title="New menu item"
      />
      <ItemForm
        onSaved={(itemId) =>
          void navigate({ to: "/menu-management/items/$itemId", params: { itemId } })
        }
      />
    </div>
  );
}
