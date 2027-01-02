import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { BookOpen, Pencil } from "lucide-react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { Panel } from "@/components/shared/panel";
import { Facts, HistoryPanel, RecordHeader, RecordMissing } from "@/components/shared/record-page";
import { RecordStatus } from "@/components/shared/record-status";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { menuKindName, menuStatuses, menuStatusName, type MenuStatus } from "@/config/menu";
import { useAccess } from "@/features/access/access-context";
import { CostBreakdown } from "@/features/costing/cost-breakdown";
import { useMenuCosts } from "@/features/costing/use-menu-costs";
import { useBranches } from "@/features/inventory/use-branches";
import { useRecordAction } from "@/lib/database";
import { percent, pesoExact } from "@/lib/format";
import { MenuPhoto } from "./menu-photo";
import {
  bundleChoicesQuery,
  dishOptionsQuery,
  itemHistoryQuery,
  menuQuery,
  photosQuery,
  pricesQuery,
  setStatus,
  sizeLabel,
} from "./menu-service";
import { PriceForm } from "./price-form";
import { DishOptionsForm } from "./dish-options-form";
import { PriceList } from "./price-list";
import { menuLook } from "./statuses";

const back = { to: "/menu-management", label: "All menu items" } as const;

export function ItemMissing() {
  return <RecordMissing what="Menu item" back={back} />;
}

export function ItemPage({ id }: { id: string }) {
  const { can, access } = useAccess();
  const { labelOf } = useBranches();
  const { data: menu } = useSuspenseQuery(menuQuery);
  const { data: prices } = useSuspenseQuery(pricesQuery(id));
  const { data: history } = useSuspenseQuery(itemHistoryQuery(id));
  const item = menu.items.find((entry) => entry.id === id);
  const { data: photos = {} } = useQuery(photosQuery(item?.imagePath ? [item.imagePath] : []));
  const costs = useMenuCosts().filter((row) => row.itemId === id);
  const change = useRecordAction(setStatus);
  const choices = useQuery({
    ...bundleChoicesQuery(id),
    enabled: item?.kind === "combo" && can("menu.manage"),
  });
  const dishOptions = useQuery({
    ...dishOptionsQuery(id),
    enabled: item !== undefined && item.kind !== "combo" && can("menu.manage"),
  });
  if (!item) return <ItemMissing />;

  const canManage = can("menu.manage");
  const several = item.branches.length > 1;
  const addOns = menu.items.filter((entry) => item.addOnIds.includes(entry.id));

  return (
    <div className="max-w-6xl space-y-5">
      <RecordHeader
        back={back}
        title={item.name}
        actions={
          <>
            {item.kind !== "combo" &&
              (item.recipe ? (
                <Button asChild variant="outline" className="h-11 bg-card">
                  <Link
                    to="/recipe-management/recipes/$recipeId"
                    params={{ recipeId: item.recipe.id }}
                  >
                    <BookOpen aria-hidden="true" /> Open recipe
                  </Link>
                </Button>
              ) : (
                can("recipes.manage") && (
                  <Button asChild className="h-11">
                    <Link to="/recipe-management/new" search={{ item: item.id }}>
                      <BookOpen aria-hidden="true" /> Write its recipe
                    </Link>
                  </Button>
                )
              ))}
            {canManage && (
              <Button asChild variant="outline" className="h-11 bg-card">
                <Link to="/menu-management/items/$itemId/edit" params={{ itemId: item.id }}>
                  <Pencil aria-hidden="true" /> Edit
                </Link>
              </Button>
            )}
          </>
        }
      >
        <p>
          {item.code}. {menuKindName(item.kind)}.{" "}
          {access.branches.find((branch) => branch.restaurantId === item.restaurantId)
            ?.restaurantName ?? ""}
        </p>
      </RecordHeader>

      <Panel title="Details">
        <div className="flex flex-col gap-5 sm:flex-row">
          <MenuPhoto
            url={item.imagePath ? photos[item.imagePath] : undefined}
            name={item.name}
            className="w-32 self-start"
          />
          <div className="min-w-0 flex-1 space-y-4">
            {item.description && <p className="max-w-prose">{item.description}</p>}
            <Facts
              facts={[
                { label: "Category", value: item.category },
                {
                  label: "Served",
                  value:
                    item.dineIn && item.takeout
                      ? "Dine-in and takeout"
                      : item.dineIn
                        ? "Dine-in only"
                        : "Takeout only",
                },
                {
                  label: "Target food cost",
                  value: `${percent(item.targetPct)}${item.ownTargetPct === null ? ", from the restaurant" : ""}`,
                },
                item.combo.length > 0 && {
                  label: "Always included",
                  value: item.combo.map((part) => `${part.quantity} × ${part.label}`).join(", "),
                },
                ...(choices.data ?? []).map((choice) => ({
                  label: `Customer chooses: ${choice.label} (${choice.picks})`,
                  value: choice.sizeIds
                    .map((sizeId) => {
                      const owner = menu.items.find((entry) =>
                        entry.sizes.some((size) => size.id === sizeId),
                      );
                      return owner ? sizeLabel(owner, sizeId) : "Item";
                    })
                    .join(", "),
                })),
                addOns.length > 0 && {
                  label: "Add-ons",
                  value: addOns.map((entry) => entry.name).join(", "),
                },
                item.sizes.length > 1 && {
                  label: "Sizes",
                  value: item.sizes.map((size) => size.name).join(", "),
                },
              ]}
            />
          </div>
        </div>
      </Panel>

      {item.kind !== "combo" && canManage && (
        <Panel
          title="Choices"
          action={
            dishOptions.data && (
              <FormDialog
                title={`Choices for ${item.name}`}
                description="The cashier picks one answer for each question."
                trigger={
                  <Button variant="outline" className="h-11 bg-card">
                    Edit choices
                  </Button>
                }
              >
                {(close) => (
                  <DishOptionsForm
                    itemId={item.id}
                    restaurantId={item.restaurantId}
                    options={dishOptions.data}
                    close={close}
                  />
                )}
              </FormDialog>
            )
          }
        >
          {dishOptions.error ? (
            <p className="text-sm text-muted-foreground">{dishOptions.error.message}</p>
          ) : !dishOptions.data?.length ? (
            <p className="text-sm text-muted-foreground">
              No choices. Add them if the customer picks a meat, flavor or sweetness.
            </p>
          ) : (
            <ul className="divide-y">
              {dishOptions.data.map((option) => (
                <li key={option.id} className="flex justify-between gap-4 py-2">
                  <span>
                    {option.label}: <strong>{option.name}</strong>
                  </span>
                  <span className="tabular-nums">
                    {option.extra > 0 ? `+${pesoExact(option.extra)}` : "Same price"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {item.branches.map((place) => (
        <Panel
          key={place.branchId}
          title={several ? labelOf(place.branchId) : "Price and availability"}
          action={<RecordStatus {...menuLook(place.status)} />}
        >
          <div className="space-y-5">
            <ul className="divide-y border-y">
              {item.sizes.map((size) => {
                const price = place.prices[size.id];
                return (
                  <li key={size.id} className="flex items-baseline justify-between gap-4 py-2.5">
                    <span>{item.sizes.length > 1 ? size.name : "Selling price"}</span>
                    <strong className="text-lg font-semibold tabular-nums">
                      {price ? pesoExact(price) : "Not set"}
                    </strong>
                  </li>
                );
              })}
            </ul>
            {canManage && (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                {place.priceWaiting ? (
                  <p className="flex min-h-11 items-center text-sm text-muted-foreground">
                    A new price is waiting for approval.
                  </p>
                ) : (
                  <FormDialog
                    title={`Price of ${item.name}`}
                    {...(several && { description: labelOf(place.branchId) })}
                    trigger={
                      <Button variant="outline" className="h-11 bg-card">
                        Change price
                      </Button>
                    }
                  >
                    {(close) => (
                      <PriceForm
                        item={item}
                        branchId={place.branchId}
                        costs={costs}
                        close={close}
                      />
                    )}
                  </FormDialog>
                )}
                <div className="sm:w-60">
                  <SelectField<MenuStatus>
                    label="Status"
                    value={place.status}
                    disabled={change.isPending}
                    options={menuStatuses.map((status) => ({
                      value: status.id,
                      label: status.name,
                    }))}
                    onChange={(status) =>
                      void change
                        .mutateAsync({ id: item.id, branchId: place.branchId, status })
                        .then(() =>
                          toast.success(
                            `${item.name} is now ${menuStatusName(status).toLowerCase()}.`,
                          ),
                        )
                        .catch((error: Error) => toast.error(error.message))
                    }
                  />
                </div>
              </div>
            )}
            {costs
              .filter((row) => row.branchId === place.branchId)
              .map((row) => (
                <CostBreakdown
                  key={row.key}
                  row={row}
                  title={
                    item.sizes.length > 1 ? `Cost and profit, ${row.label}` : "Cost and profit"
                  }
                />
              ))}
          </div>
        </Panel>
      ))}

      {prices.length > 0 && (
        <section aria-labelledby="price-history" className="space-y-3">
          <h2 id="price-history" className="text-lg font-semibold">
            Price history
          </h2>
          <PriceList requests={prices} showItem={false} />
        </section>
      )}
      {history.length > 0 && <HistoryPanel entries={history} title="Changes to this item" />}
    </div>
  );
}
