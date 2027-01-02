import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { call } from "@/lib/database";

const root = ["staff-meal"] as const;
const unit = z.enum(["kg", "g", "L", "mL", "pcs", "pack", "box", "sack"]);
const kind = z.enum(["menu", "ingredients", "money"]);
const meal = z.object({
  id: z.string(),
  kind,
  who: z.string(),
  items: z.array(z.string()),
  by: z.string(),
  at: z.string(),
});

const optionsSchema = z.object({
  dishes: z.array(z.object({ sizeId: z.string(), name: z.string() })),
  ingredients: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      baseUnit: unit,
      purchaseUnit: unit,
      unitsPerPurchase: z.coerce.number(),
    }),
  ),
  today: z.array(meal),
});
export type MealOptions = z.infer<typeof optionsSchema>;

const reportSchema = z.object({
  total: z.number(),
  day: z.number(),
  entries: z.array(meal.extend({ cost: z.number(), cancelled: z.boolean() })),
});

export const optionsQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "options", branchId],
    queryFn: async () =>
      optionsSchema.parse(await call("staff_meal_options", { _branch_id: branchId })),
  });
export const mealReportQuery = (branchId: string, date: string) =>
  queryOptions({
    queryKey: [...root, "report", branchId, date],
    queryFn: async () =>
      reportSchema.parse(await call("staff_meal_report", { _branch_id: branchId, _date: date })),
    retry: false,
  });

export type MealLine =
  { size_id: string; quantity: number } | { ingredient_id: string; quantity: number; unit: string };

export const recordMeal = (input: {
  id: string;
  branchId: string;
  kind: z.infer<typeof kind>;
  who: string;
  lines: MealLine[];
  amount: number | null;
  method: "cash" | "gcash";
}) =>
  call("record_staff_meal", {
    _id: input.id,
    _branch_id: input.branchId,
    _kind: input.kind,
    _who: input.who,
    _lines: input.lines,
    // Only a money record has an amount.
    _amount: input.amount as number,
    _method: input.method,
  });
export const cancelMeal = (id: string) => call("cancel_staff_meal", { _id: id });
