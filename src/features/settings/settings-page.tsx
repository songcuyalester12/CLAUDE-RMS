import { useSuspenseQuery } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { KitchenRulesSection } from "./kitchen-rules";
import { PurchasingRulesSection } from "./purchasing-rules";
import { AddRestaurantDialog, BranchDialog, EditRestaurantDialog } from "./restaurant-dialogs";
import {
  restaurantsQuery,
  useSaveRestaurant,
  type Branch,
  type Restaurant,
} from "./restaurants-service";

export function SettingsPage() {
  const { data: restaurants } = useSuspenseQuery(restaurantsQuery);
  const { access } = useAccess();
  const canEdit = access.role === "owner";

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Restaurants and branches</h1>
          <p className="mt-1 text-muted-foreground">
            {canEdit
              ? "Names, tax and targets for each restaurant."
              : "Only the owner can change these."}
          </p>
        </div>
        {canEdit && (
          <AddRestaurantDialog
            trigger={
              <Button className="h-11">
                <Plus aria-hidden="true" /> Add restaurant
              </Button>
            }
          />
        )}
      </div>
      {restaurants.map((restaurant) => (
        <RestaurantPanel key={restaurant.id} restaurant={restaurant} canEdit={canEdit} />
      ))}
    </div>
  );
}

function RestaurantPanel({ restaurant, canEdit }: { restaurant: Restaurant; canEdit: boolean }) {
  const settings = restaurant.restaurant_settings;
  const facts = settings
    ? [
        {
          label: "Tax",
          value: settings.tax_registration === "vat" ? `VAT, ${settings.vat_rate_pct}%` : "Non-VAT",
        },
        { label: "Target food cost", value: `${settings.target_food_cost_pct}%` },
        { label: "Wastage limit", value: `${settings.wastage_limit_pct}% of net sales` },
      ]
    : [];

  return (
    <Panel title={restaurant.name} action={<StatusBadge active={restaurant.is_active} />}>
      <dl className="grid gap-3 sm:grid-cols-3">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt className="text-sm text-muted-foreground">{fact.label}</dt>
            <dd className="font-medium">{fact.value}</dd>
          </div>
        ))}
      </dl>
      {canEdit && (
        <div className="mt-4 flex flex-wrap gap-2">
          <EditRestaurantDialog
            restaurant={restaurant}
            trigger={
              <Button variant="outline" className="h-10 bg-card">
                <Pencil aria-hidden="true" /> Edit restaurant
              </Button>
            }
          />
          <ActiveButton kind="restaurant" item={restaurant} />
        </div>
      )}
      <h3 className="mt-6 mb-1 text-sm font-semibold">Branches</h3>
      <ul className="divide-y border-y">
        {restaurant.branches.map((branch) => (
          <li
            key={branch.id}
            className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 font-medium">
                {branch.name} <StatusBadge active={branch.is_active} />
              </div>
              <p className="text-sm text-muted-foreground">{branch.address ?? "No address yet"}</p>
            </div>
            {canEdit && (
              <div className="flex shrink-0 gap-2">
                <BranchDialog
                  restaurant={restaurant}
                  branch={branch}
                  trigger={
                    <Button
                      variant="outline"
                      className="h-10 bg-card"
                      aria-label={`Edit ${branch.name}`}
                    >
                      <Pencil aria-hidden="true" /> Edit
                    </Button>
                  }
                />
                <ActiveButton kind="branch" item={branch} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="mt-4">
          <BranchDialog
            restaurant={restaurant}
            trigger={
              <Button variant="outline" className="h-10 bg-card">
                <Plus aria-hidden="true" /> Add branch
              </Button>
            }
          />
        </div>
      )}
      <PurchasingRulesSection restaurantId={restaurant.id} canEdit={canEdit} />
      <KitchenRulesSection restaurantId={restaurant.id} canEdit={canEdit} />
    </Panel>
  );
}

function ActiveButton({
  kind,
  item,
}: {
  kind: "restaurant" | "branch";
  item: Restaurant | Branch;
}) {
  const save = useSaveRestaurant();
  function setActive(isActive: boolean) {
    save.mutate(
      {
        type: kind === "restaurant" ? "restaurant-active" : "branch-active",
        id: item.id,
        isActive,
      },
      {
        onSuccess: () =>
          toast.success(`${item.name} was ${isActive ? "turned back on" : "deactivated"}.`),
        onError: (error) => toast.error(error.message),
      },
    );
  }

  if (!item.is_active) {
    return (
      <Button
        variant="outline"
        className="h-10 bg-card"
        disabled={save.isPending}
        onClick={() => setActive(true)}
      >
        Reactivate
      </Button>
    );
  }
  return (
    <ConfirmDialog
      trigger={
        <Button
          variant="ghost"
          className="h-10 text-destructive hover:text-destructive"
          disabled={save.isPending}
        >
          Deactivate
        </Button>
      }
      title={`Deactivate ${item.name}?`}
      description={`Employees assigned only to this ${kind} will lose access until you turn it back on. Nothing is deleted.`}
      confirmLabel="Deactivate"
      onConfirm={() => setActive(false)}
    />
  );
}
