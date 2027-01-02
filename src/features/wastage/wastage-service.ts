import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import type { MealLine } from "@/features/staff-meal/staff-meal-service";
import { call } from "@/lib/database";
import { uploadDocument } from "@/lib/documents";

export const reasons = [
  { value: "spoiled", label: "Spoiled" },
  { value: "burnt", label: "Burnt or cooked wrong" },
  { value: "expired", label: "Expired" },
  { value: "returned", label: "Returned by customer" },
  { value: "dropped", label: "Dropped or spilled" },
  { value: "other", label: "Other" },
] as const;
export type Reason = (typeof reasons)[number]["value"];
export const reasonName = (reason: string) =>
  reasons.find((item) => item.value === reason)?.label ?? reason;

const root = ["wastage"] as const;
const unit = z.enum(["kg", "g", "L", "mL", "pcs", "pack", "box", "sack"]);
const entry = z.object({
  id: z.string(),
  reason: z.string(),
  note: z.string().nullable(),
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
  today: z.array(entry),
});
export type WastageOptions = z.infer<typeof optionsSchema>;
const named = z.object({ cost: z.number() });
const reportSchema = z.object({
  total: z.number(),
  day: z.number(),
  byReason: z.array(named.extend({ reason: z.string() })),
  top: z.array(named.extend({ name: z.string() })),
  entries: z.array(
    entry.extend({ cost: z.number(), photoPath: z.string().nullable(), cancelled: z.boolean() }),
  ),
});

export const optionsQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "options", branchId],
    queryFn: async () =>
      optionsSchema.parse(await call("wastage_options", { _branch_id: branchId })),
    retry: false,
  });
export const reportQuery = (branchId: string, date: string) =>
  queryOptions({
    queryKey: [...root, "report", branchId, date],
    queryFn: async () =>
      reportSchema.parse(await call("wastage_report", { _branch_id: branchId, _date: date })),
    retry: false,
  });

export async function recordWastage(input: {
  id: string;
  branchId: string;
  kind: "menu" | "ingredients";
  reason: Reason;
  note: string;
  lines: MealLine[];
  photo: File | null;
}) {
  const path = input.photo ? await uploadDocument(input.branchId, input.photo) : null;
  await call("record_wastage", {
    _id: input.id,
    _branch_id: input.branchId,
    _kind: input.kind,
    _reason: input.reason,
    _note: input.note,
    _lines: input.lines,
    // No photo is sent as null.
    _photo_path: path as string,
  });
}
export const cancelWastage = (id: string) => call("cancel_wastage", { _id: id });
