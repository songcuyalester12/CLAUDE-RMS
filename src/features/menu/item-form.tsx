import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Camera, Plus, Trash2, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { SelectField } from "@/components/shared/select-field";
import { SwitchField } from "@/components/shared/switch-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { menuKinds, menuStatuses, type MenuKind, type MenuStatus } from "@/config/menu";
import { useAccess } from "@/features/access/access-context";
import { IngredientPicker } from "@/features/inventory/ingredient-picker";
import { useBranches } from "@/features/inventory/use-branches";
import { useRecordAction } from "@/lib/database";
import { uploadMenuPhoto } from "@/lib/documents";
import { BundleChoices, type ChoiceDraft } from "./bundle-choices";
import { normalTotal } from "./bundle-price";
import { BundlePriceFields } from "./bundle-price-fields";
import { CategoryForm } from "./category-form";
import {
  bundleChoicesQuery,
  menuQuery,
  photosQuery,
  requestPrices,
  saveItem,
  sizeLabel,
  type MenuItem,
  type MenuItemInput,
} from "./menu-service";
import { MenuPhoto } from "./menu-photo";

interface SizeDraft {
  id: string;
  name: string;
  price: string;
}

const kindHints: Record<MenuKind, string> = {
  dish: "Anything sold on its own.",
  add_on: "Sold only with a dish, such as extra rice or egg.",
  combo: "Several menu items sold together for one price. No senior or PWD discount.",
};

/** Saves the item, its new photo and, for a new item, its first prices. */
async function saveAll({
  item,
  photo,
  prices,
}: {
  item: MenuItemInput;
  photo: File | null;
  prices: { requestId: string; branchId: string; lines: { sizeId: string; price: number }[] }[];
}) {
  const imagePath = photo ? await uploadMenuPhoto(item.restaurantId, photo) : item.imagePath;
  await saveItem({ ...item, imagePath });
  for (const price of prices) {
    await requestPrices({
      id: price.requestId,
      itemId: item.id,
      branchId: price.branchId,
      reason: "First price",
      prices: price.lines.map((line) => ({ ...line, regularPrice: null })),
    });
  }
}

export function ItemForm({ item, onSaved }: { item?: MenuItem; onSaved: (id: string) => void }) {
  const { access } = useAccess();
  const { branches: allBranches, labelOf } = useBranches();
  const { data: menu } = useSuspenseQuery(menuQuery);
  const save = useRecordAction(saveAll);
  const { data: photos = {} } = useQuery(photosQuery(item?.imagePath ? [item.imagePath] : []));
  const photoId = useId();

  const restaurants = [
    ...new Map(allBranches.map((branch) => [branch.restaurantId, branch.restaurantName])),
  ].map(([value, label]) => ({ value, label }));

  const [id] = useState(() => item?.id ?? crypto.randomUUID());
  const [requestIds, setRequestIds] = useState<Record<string, string>>({});
  const [restaurantId, setRestaurantId] = useState(
    item?.restaurantId ?? (restaurants.length === 1 ? restaurants[0]?.value : undefined) ?? "",
  );
  const [kind, setKind] = useState<MenuKind>(item?.kind ?? "dish");
  const [name, setName] = useState(item?.name ?? "");
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [target, setTarget] = useState(item?.ownTargetPct ? String(item.ownTargetPct) : "");
  const [dineIn, setDineIn] = useState(item?.dineIn ?? true);
  const [takeout, setTakeout] = useState(item?.takeout ?? true);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [keepsPhoto, setKeepsPhoto] = useState(true);
  const [sizes, setSizes] = useState<SizeDraft[]>(
    () =>
      item?.sizes.map((size) => ({ ...size, price: "" })) ?? [
        { id: crypto.randomUUID(), name: "Regular", price: "" },
      ],
  );
  const [statuses, setStatuses] = useState<Record<string, MenuStatus>>(() =>
    Object.fromEntries((item?.branches ?? []).map((place) => [place.branchId, place.status])),
  );
  const [addOnIds, setAddOnIds] = useState(item?.addOnIds ?? []);
  const [combo, setCombo] = useState<{ sizeId: string; quantity: string }[]>(
    () =>
      item?.combo.map((part) => ({ sizeId: part.sizeId, quantity: String(part.quantity) })) ?? [],
  );
  const [problem, setProblem] = useState<string | null>(null);
  const stored = useQuery({
    ...bundleChoicesQuery(item?.id ?? ""),
    enabled: item?.kind === "combo",
  });
  // Null until changed, so that what is saved stays when it has not been touched.
  const [edited, setEdited] = useState<ChoiceDraft[] | null>(null);
  const choices: ChoiceDraft[] =
    edited ??
    (stored.data ?? []).map((choice) => ({
      key: choice.id,
      label: choice.label,
      picks: String(choice.picks),
      perPick: String(choice.perPick),
      sizeIds: choice.sizeIds,
    }));

  useEffect(() => {
    if (!photo) return setPreview(null);
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const branches = allBranches.filter((branch) => branch.restaurantId === restaurantId);
  const categories = menu.categories.filter(
    (entry) =>
      entry.restaurantId === restaurantId && (entry.isActive || entry.id === item?.categoryId),
  );
  const siblings = menu.items.filter((entry) => entry.restaurantId === restaurantId);
  const addOns = siblings.filter((entry) => entry.kind === "add_on");
  const parts = siblings
    .filter((entry) => entry.kind !== "combo")
    .flatMap((entry) =>
      entry.sizes.map((size) => ({
        id: size.id,
        name: sizeLabel(entry, size.id),
        code: entry.code,
      })),
    );
  const savedPhoto = keepsPhoto && item?.imagePath ? photos[item.imagePath] : undefined;
  const photoUrl = preview ?? savedPhoto;
  const defaultTarget = branches[0]?.targetFoodCostPct;

  function changeSize(sizeId: string, next: Partial<SizeDraft>) {
    setSizes(sizes.map((size) => (size.id === sizeId ? { ...size, ...next } : size)));
  }

  function submit() {
    setProblem(null);
    if (!restaurantId) return setProblem("Choose a restaurant.");
    if (!categoryId) return setProblem("Choose a category.");
    if (!dineIn && !takeout) return setProblem("Choose dine-in, takeout or both.");
    if (kind === "combo" && item?.kind === "combo" && !stored.data) {
      return setProblem("The bundle's choices are still loading. Try again.");
    }
    if (kind === "combo" && combo.length === 0 && choices.length === 0) {
      return setProblem("Add what the bundle includes.");
    }
    if (kind === "combo" && combo.some((part) => !(Number(part.quantity) > 0))) {
      return setProblem("Enter how many of each item the bundle includes.");
    }
    if (kind === "combo" && choices.some((choice) => choice.sizeIds.length === 0)) {
      return setProblem("Add at least one flavor to each choice.");
    }
    const priced = item
      ? []
      : sizes.flatMap((size) =>
          Number(size.price) > 0 ? [{ sizeId: size.id, price: Number(size.price) }] : [],
        );
    // Kept between tries, so a price is requested once even when the first try is cut off.
    const ids = Object.fromEntries(
      branches.map((branch) => [branch.id, requestIds[branch.id] ?? crypto.randomUUID()]),
    );
    setRequestIds(ids);
    save
      .mutateAsync({
        photo,
        item: {
          id,
          restaurantId,
          kind,
          categoryId,
          name,
          description,
          imagePath: keepsPhoto ? (item?.imagePath ?? null) : null,
          targetPct: target === "" ? null : Number(target),
          dineIn,
          takeout,
          sizes: sizes.map((size) => ({ id: size.id, name: size.name })),
          branches: branches.map((branch) => ({
            branchId: branch.id,
            status: statuses[branch.id] ?? "active",
          })),
          addOnIds: kind === "dish" ? addOnIds : [],
          choices:
            kind === "combo"
              ? edited?.map((choice) => ({
                  label: choice.label,
                  picks: Number(choice.picks),
                  perPick: Number(choice.perPick),
                  sizeIds: choice.sizeIds,
                }))
              : undefined,
          combo:
            kind === "combo"
              ? combo.map((part) => ({ sizeId: part.sizeId, quantity: Number(part.quantity) }))
              : [],
        },
        prices:
          priced.length > 0
            ? branches.map((branch) => ({
                requestId: ids[branch.id] ?? crypto.randomUUID(),
                branchId: branch.id,
                lines: priced,
              }))
            : [],
      })
      .then(() => {
        toast.success(
          priced.length > 0 && access.role !== "owner"
            ? `${name.trim()} was saved. Its price waits for approval.`
            : `${name.trim()} was saved.`,
        );
        onSaved(id);
      })
      .catch((error: Error) =>
        setProblem(
          error.message.startsWith("This name")
            ? "This restaurant already has a menu item, or this item a size, with this name."
            : error.message,
        ),
      );
  }

  return (
    <form
      className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="min-w-0 space-y-5">
        <Panel title="Menu item">
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {!item && restaurants.length > 1 && (
                <SelectField
                  label="Restaurant"
                  value={restaurantId}
                  options={restaurants}
                  placeholder="Choose a restaurant"
                  onChange={(next) => {
                    setRestaurantId(next);
                    setCategoryId("");
                    setAddOnIds([]);
                    setCombo([]);
                  }}
                />
              )}
              {(!item || item.kind === "dish") && (
                <SelectField<MenuKind>
                  label="Type"
                  value={kind}
                  onChange={setKind}
                  hint={kindHints[kind]}
                  options={menuKinds
                    .filter((entry) => !item || entry.id !== "add_on")
                    .map((entry) => ({ value: entry.id, label: entry.name }))}
                />
              )}
            </div>
            <FormField
              label="Name"
              required
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <SelectField
                  label="Category"
                  value={categoryId}
                  disabled={!restaurantId}
                  onChange={setCategoryId}
                  placeholder={categories.length === 0 ? "Add the first category" : "Choose"}
                  options={categories.map((entry) => ({ value: entry.id, label: entry.name }))}
                />
              </div>
              {restaurantId && (
                <FormDialog
                  title="Add category"
                  trigger={
                    <Button type="button" variant="outline" className="h-11 bg-card">
                      <Plus aria-hidden="true" /> New
                    </Button>
                  }
                >
                  {(close) => (
                    <CategoryForm
                      restaurantId={restaurantId}
                      onSaved={(next) => {
                        setCategoryId(next);
                        close();
                      }}
                    />
                  )}
                </FormDialog>
              )}
            </div>
            <TextAreaField
              label="Description (optional)"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
        </Panel>

        <Panel
          title={item ? "Sizes" : "Sizes and price"}
          description={
            item
              ? "Prices are changed on the item's page, because they need approval."
              : branches.length > 1
                ? "This price starts in every branch. You can change it per branch later."
                : "Prices include VAT when the restaurant is VAT-registered."
          }
        >
          <ul className="space-y-3">
            {sizes.map((size, index) => (
              <li
                key={size.id}
                className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2"
              >
                <div className={item ? "col-span-2" : undefined}>
                  <FormField
                    label="Size"
                    aria-label={`Name of size ${index + 1}`}
                    required
                    maxLength={40}
                    value={size.name}
                    onChange={(event) => changeSize(size.id, { name: event.target.value })}
                  />
                </div>
                {!item && (
                  <FormField
                    label="Price (₱)"
                    aria-label={`Price of size ${index + 1}`}
                    type="number"
                    inputMode="decimal"
                    min={0.01}
                    step={0.01}
                    value={size.price}
                    onChange={(event) => changeSize(size.id, { price: event.target.value })}
                  />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11"
                  disabled={sizes.length === 1}
                  aria-label={`Remove size ${size.name || index + 1}`}
                  onClick={() => setSizes(sizes.filter((other) => other.id !== size.id))}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
          {kind === "combo" && !item && sizes[0] && (
            <div className="mt-3">
              <BundlePriceFields
                normal={normalTotal(
                  combo.map((part) => ({ sizeId: part.sizeId, quantity: Number(part.quantity) })),
                  choices.map((choice) => ({
                    picks: Number(choice.picks),
                    perPick: Number(choice.perPick),
                    sizeIds: choice.sizeIds,
                  })),
                  (sizeId) => {
                    const owner = siblings.find((entry) =>
                      entry.sizes.some((size) => size.id === sizeId),
                    );
                    return (
                      owner?.branches.find((place) => place.branchId === branches[0]?.id)?.prices[
                        sizeId
                      ] ?? null
                    );
                  },
                )}
                price={sizes[0].price}
                onPrice={(price) => changeSize(sizes[0]!.id, { price })}
              />
            </div>
          )}
          {kind !== "combo" && (
            <Button
              type="button"
              variant="outline"
              className="mt-3 h-11 w-fit bg-card"
              onClick={() => setSizes([...sizes, { id: crypto.randomUUID(), name: "", price: "" }])}
            >
              <Plus aria-hidden="true" /> Add size
            </Button>
          )}
        </Panel>

        {kind === "combo" && restaurantId && (
          <Panel title="Always included">
            {parts.length === 0 ? (
              <p className="text-muted-foreground">Add its dishes to the menu first.</p>
            ) : (
              <div className="space-y-3">
                {combo.length > 0 && (
                  <ul className="space-y-3">
                    {combo.map((part) => {
                      const label = parts.find((entry) => entry.id === part.sizeId)?.name ?? "Item";
                      return (
                        <li
                          key={part.sizeId}
                          className="grid grid-cols-[minmax(0,1fr)_6rem_auto] items-end gap-2"
                        >
                          <p className="flex min-h-11 items-center font-medium">{label}</p>
                          <FormField
                            label="How many"
                            aria-label={`How many ${label}`}
                            type="number"
                            inputMode="decimal"
                            min={0.01}
                            step={0.01}
                            required
                            value={part.quantity}
                            onChange={(event) =>
                              setCombo(
                                combo.map((other) =>
                                  other.sizeId === part.sizeId
                                    ? { ...other, quantity: event.target.value }
                                    : other,
                                ),
                              )
                            }
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-11"
                            aria-label={`Remove ${label}`}
                            onClick={() =>
                              setCombo(combo.filter((other) => other.sizeId !== part.sizeId))
                            }
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <IngredientPicker
                  label="Add a menu item"
                  placeholder="Choose a menu item"
                  value={null}
                  onChange={(next) => next && setCombo([...combo, { sizeId: next, quantity: "1" }])}
                  options={parts.filter((entry) => !combo.some((part) => part.sizeId === entry.id))}
                />
              </div>
            )}
          </Panel>
        )}

        {kind === "combo" && restaurantId && (
          <BundleChoices choices={choices} options={parts} onChange={setEdited} />
        )}

        {kind === "dish" && addOns.length > 0 && (
          <Panel title="Add-ons" description="What a customer may add to this dish.">
            <div className="space-y-3">
              {addOnIds.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {addOns
                    .filter((entry) => addOnIds.includes(entry.id))
                    .map((entry) => (
                      <li key={entry.id}>
                        <Button
                          type="button"
                          variant="secondary"
                          className="h-9"
                          aria-label={`Remove ${entry.name}`}
                          onClick={() =>
                            setAddOnIds(addOnIds.filter((other) => other !== entry.id))
                          }
                        >
                          {entry.name} <X aria-hidden="true" />
                        </Button>
                      </li>
                    ))}
                </ul>
              )}
              <IngredientPicker
                label="Add an add-on"
                placeholder="Choose an add-on"
                value={null}
                onChange={(next) => next && setAddOnIds([...addOnIds, next])}
                options={addOns.filter((entry) => !addOnIds.includes(entry.id))}
              />
            </div>
          </Panel>
        )}
      </div>

      <div className="min-w-0 space-y-5">
        <Panel title="Photo">
          <div className="flex items-center gap-4">
            <MenuPhoto url={photoUrl} name="Menu photo" className="w-28" />
            <div className="min-w-0 space-y-2">
              <Button asChild variant="outline" className="h-11 bg-card">
                <label htmlFor={photoId} className="cursor-pointer focus-within:ring-2">
                  <Camera aria-hidden="true" /> {photoUrl ? "Change photo" : "Add photo"}
                  <input
                    id={photoId}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(event) => {
                      setPhoto(event.target.files?.[0] ?? null);
                      // Browsers ignore a repeated choice, so a removed photo could not be picked again.
                      event.target.value = "";
                    }}
                  />
                </label>
              </Button>
              {photoUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-10"
                  onClick={() => {
                    setPhoto(null);
                    setKeepsPhoto(false);
                  }}
                >
                  Remove photo
                </Button>
              )}
            </div>
          </div>
        </Panel>
        <Panel title="Where it is sold">
          <div className="space-y-4">
            <div>
              <SwitchField label="Dine-in" checked={dineIn} onChange={setDineIn} />
              <SwitchField label="Takeout" checked={takeout} onChange={setTakeout} />
            </div>
            {branches.map((branch) => (
              <SelectField<MenuStatus>
                key={branch.id}
                label={branches.length > 1 ? `Status in ${labelOf(branch.id)}` : "Status"}
                value={statuses[branch.id] ?? "active"}
                onChange={(status) => setStatuses({ ...statuses, [branch.id]: status })}
                options={menuStatuses.map((status) => ({ value: status.id, label: status.name }))}
              />
            ))}
            <FormField
              label="Target food cost (%)"
              hint={
                defaultTarget
                  ? `Leave blank to use the restaurant's ${defaultTarget}%.`
                  : "Leave blank to use the restaurant's target."
              }
              type="number"
              inputMode="decimal"
              min={1}
              max={100}
              step={0.01}
              value={target}
              onChange={(event) => setTarget(event.target.value)}
            />
            <FormError message={problem} />
            <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save menu item"}
            </Button>
          </div>
        </Panel>
      </div>
    </form>
  );
}
