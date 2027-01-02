import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { menuKinds, menuStatuses, type MenuKind, type MenuStatus } from "@/config/menu";
import {
  historySchema,
  outcomeSchema,
  type Decision,
} from "@/features/purchasing/purchasing-service";
import { call } from "@/lib/database";
import { menuPhotoUrls } from "@/lib/documents";

/** Menu categories, items and selling prices. */
const root = ["kitchen", "menu"] as const;

const categorySchema = z.object({
  id: z.string(),
  restaurantId: z.string(),
  name: z.string(),
  isActive: z.boolean(),
});
export type MenuCategory = z.infer<typeof categorySchema>;

const itemSchema = z.object({
  id: z.string(),
  restaurantId: z.string(),
  code: z.string(),
  kind: z.enum(menuKinds.map((kind) => kind.id)),
  categoryId: z.string(),
  category: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  imagePath: z.string().nullable(),
  /** Null when the item follows the restaurant's own target. */
  ownTargetPct: z.number().nullable(),
  targetPct: z.number(),
  dineIn: z.boolean(),
  takeout: z.boolean(),
  sizes: z.array(z.object({ id: z.string(), name: z.string() })),
  branches: z.array(
    z.object({
      branchId: z.string(),
      status: z.enum(menuStatuses.map((status) => status.id)),
      priceWaiting: z.boolean(),
      /** The approved price of each size. Null when it has none yet. */
      prices: z.record(z.string(), z.number().nullable()),
      /** The regular price of each size on promo. Null when it is not a promo. */
      regularPrices: z.record(z.string(), z.number().nullable()),
    }),
  ),
  addOnIds: z.array(z.string()),
  combo: z.array(z.object({ sizeId: z.string(), label: z.string(), quantity: z.number() })),
  recipe: z.object({ id: z.string(), reference: z.string(), isApproved: z.boolean() }).nullable(),
});
export type MenuItem = z.infer<typeof itemSchema>;

export const menuQuery = queryOptions({
  queryKey: [...root, "items"],
  queryFn: async () =>
    z
      .object({ categories: z.array(categorySchema), items: z.array(itemSchema) })
      .parse(await call("list_menu", {})),
});

/** "Halo-halo, Large", or just "Halo-halo" when it has one size. */
export function sizeLabel(item: MenuItem, sizeId: string): string {
  const size = item.sizes.find((entry) => entry.id === sizeId);
  return item.sizes.length > 1 && size ? `${item.name}, ${size.name}` : item.name;
}

export function photosQuery(paths: string[]) {
  const sorted = [...new Set(paths)].sort();
  return queryOptions({
    queryKey: ["menu-photos", sorted],
    queryFn: () => menuPhotoUrls(sorted),
    // The addresses expire after an hour.
    staleTime: 40 * 60_000,
    refetchInterval: 45 * 60_000,
  });
}

export function itemHistoryQuery(id: string) {
  return queryOptions({
    queryKey: [...root, "history", id],
    queryFn: async () =>
      historySchema.parse((await call("get_menu_item_history", { _id: id })) ?? []),
  });
}

const priceRequestSchema = z.object({
  id: z.string(),
  reference: z.string(),
  itemId: z.string(),
  item: z.string(),
  branchId: z.string(),
  reason: z.string(),
  status: z.enum(["pending", "approved", "rejected", "cancelled"]),
  requestedBy: z.string(),
  requestedAt: z.string(),
  reviewedBy: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  reviewNote: z.string().nullable(),
  canReview: z.boolean(),
  canCancel: z.boolean(),
  lines: z.array(
    z.object({
      sizeId: z.string(),
      size: z.string(),
      price: z.number(),
      previous: z.number().nullable(),
      regularPrice: z.number().nullable(),
    }),
  ),
});
export type PriceRequest = z.infer<typeof priceRequestSchema>;

/** Price changes of one item, or the waiting and newest ones of all items. */
export function pricesQuery(itemId: string | null) {
  return queryOptions({
    queryKey: [...root, "prices", itemId],
    queryFn: async () =>
      z.array(priceRequestSchema).parse(await call("list_menu_prices", { _menu_item_id: itemId })),
  });
}

export const waitingPricesQuery = queryOptions({
  queryKey: [...root, "waiting-prices"],
  queryFn: async () => z.number().parse(await call("count_price_approvals", {})),
});

// ---------------------------------------------------------------- changing

export const saveCategory = (input: MenuCategory) =>
  call("save_menu_category", {
    _id: input.id,
    _restaurant_id: input.restaurantId,
    _name: input.name,
    _is_active: input.isActive,
  });

export interface MenuItemInput {
  id: string;
  restaurantId: string;
  kind: MenuKind;
  categoryId: string;
  name: string;
  description: string;
  imagePath: string | null;
  targetPct: number | null;
  dineIn: boolean;
  takeout: boolean;
  sizes: { id: string; name: string }[];
  branches: { branchId: string; status: MenuStatus }[];
  addOnIds: string[];
  combo: { sizeId: string; quantity: number }[];
  /** Left out to keep the bundle's choices as they are. */
  choices?: ChoiceInput[] | undefined;
}

export interface ChoiceInput {
  label: string;
  picks: number;
  /** How much of the flavor's dish one pick takes. */
  perPick: number;
  sizeIds: string[];
}

const choiceSchema = z.array(
  z.object({
    id: z.string(),
    label: z.string(),
    picks: z.number(),
    perPick: z.number(),
    sizeIds: z.array(z.string()),
  }),
);

export const bundleChoicesQuery = (itemId: string) =>
  queryOptions({
    queryKey: [...root, "choices", itemId],
    queryFn: async () =>
      choiceSchema.parse(await call("list_bundle_choices", { _item_id: itemId })),
  });

export const saveItem = (input: MenuItemInput) =>
  call("save_menu_item", {
    _id: input.id,
    _details: {
      restaurant_id: input.restaurantId,
      kind: input.kind,
      category_id: input.categoryId,
      name: input.name,
      description: input.description,
      image_path: input.imagePath,
      target_food_cost_pct: input.targetPct,
      dine_in: input.dineIn,
      takeout: input.takeout,
      ...(input.choices && {
        choices: input.choices.map((choice) => ({
          label: choice.label,
          picks: choice.picks,
          per_pick: choice.perPick,
          size_ids: choice.sizeIds,
        })),
      }),
    },
    _sizes: input.sizes,
    _branches: input.branches.map((branch) => ({
      branch_id: branch.branchId,
      status: branch.status,
    })),
    _add_on_ids: input.addOnIds,
    _combo: input.combo.map((part) => ({ size_id: part.sizeId, quantity: part.quantity })),
  });

export const setStatus = (input: { id: string; branchId: string; status: MenuStatus }) =>
  call("set_menu_status", { _id: input.id, _branch_id: input.branchId, _status: input.status });

export async function requestPrices(input: {
  id: string;
  itemId: string;
  branchId: string;
  reason: string;
  prices: { sizeId: string; price: number; regularPrice: number | null }[];
}) {
  return outcomeSchema.parse(
    await call("request_menu_prices", {
      _id: input.id,
      _menu_item_id: input.itemId,
      _branch_id: input.branchId,
      _reason: input.reason,
      _prices: input.prices.map((line) => ({
        size_id: line.sizeId,
        price: line.price,
        regular_price: line.regularPrice,
      })),
    }),
  );
}
export const reviewPrices = (input: Decision) =>
  call("review_menu_prices", { _id: input.id, _approve: input.approve, _note: input.note });
export const cancelPrices = (id: string) => call("cancel_menu_prices", { _id: id });

const dishOptionSchema = z.array(
  z.object({
    id: z.string(),
    label: z.string(),
    name: z.string(),
    extra: z.number(),
    ingredientId: z.string().nullable(),
    quantity: z.number().nullable(),
  }),
);
export type DishOption = z.infer<typeof dishOptionSchema>[number];

export const dishOptionsQuery = (itemId: string) =>
  queryOptions({
    queryKey: [...root, "options", itemId],
    queryFn: async () =>
      dishOptionSchema.parse(await call("list_menu_options", { _item_id: itemId })),
    retry: false,
  });

export const saveDishOptions = (input: { itemId: string; options: DishOption[] }) =>
  call("save_menu_options", { _item_id: input.itemId, _options: input.options });
