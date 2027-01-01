import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { stockUnits } from "@/config/inventory";
import { alertSchema } from "@/features/recipes/recipes-service";
import { call } from "@/lib/database";

/** Standard costs and profit of the menu, and what changed them. Never sales: those come with the POS. */
const root = ["kitchen", "costing"] as const;

const unit = z.enum(stockUnits.map((item) => item.id));

const menuCostSchema = z.object({
  itemId: z.string(),
  sizeId: z.string(),
  branchId: z.string(),
  price: z.number().nullable(),
  food: z.number().nullable(),
  packagingDineIn: z.number().nullable(),
  packagingTakeout: z.number().nullable(),
  /** Part of the cost comes from a prepared item's recipe, because none is in stock. */
  estimated: z.boolean().nullable(),
  /** Ingredients without a cost. */
  missing: z.array(z.string()),
  /** Items without an approved recipe. A combo can have several. */
  noRecipe: z.array(z.string()),
});
export type MenuCost = z.infer<typeof menuCostSchema>;

export const menuCostsQuery = queryOptions({
  queryKey: [...root, "menu"],
  queryFn: async () => z.array(menuCostSchema).parse(await call("list_menu_costs", {})),
});

const eventsSchema = z.object({
  priceIncreases: z.array(
    z.object({
      receiptId: z.string(),
      branchId: z.string(),
      ingredient: z.string(),
      unit,
      price: z.number(),
      previous: z.number(),
      at: z.string(),
      isAlert: z.boolean(),
      /** Menu items that use it, also inside prepared items, with the extra cost of one serving. */
      affected: z.array(z.object({ itemId: z.string(), name: z.string(), effect: z.number() })),
    }),
  ),
  batches: z.array(
    z.object({
      id: z.string(),
      reference: z.string(),
      branchId: z.string(),
      item: z.string(),
      unit,
      expected: z.number(),
      actual: z.number(),
      cost: z.number().nullable(),
      status: z.enum(["pending", "posted"]),
      at: z.string(),
    }),
  ),
  portions: z.array(
    z.object({
      itemId: z.string(),
      name: z.string(),
      branchId: z.string(),
      checks: z.number(),
      outside: z.number(),
      averagePct: z.number(),
      cost: z.number().nullable(),
    }),
  ),
  alerts: z.array(alertSchema),
});

export function costEventsQuery(branchId: string | null, from: string, to: string) {
  return queryOptions({
    queryKey: [...root, "events", branchId, from, to],
    queryFn: async () =>
      eventsSchema.parse(
        await call("food_cost_events", { _branch_id: branchId, _from: from, _to: to }),
      ),
  });
}
