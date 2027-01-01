import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { z } from "zod";

import {
  ingredientCategories,
  movementTypes,
  stockUnits,
  type MovementType,
} from "@/config/inventory";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { call } from "@/lib/database";

const unit = z.enum(stockUnits.map((item) => item.id));
const category = z.enum(ingredientCategories.map((item) => item.id));

const root = ["inventory"] as const;

// ---------------------------------------------------------------- reading

async function fetchLocations() {
  const { data, error } = await supabase
    .from("storage_locations")
    .select("id, branch_id, name, is_active")
    .order("created_at")
    .order("id");
  if (error) throw error;
  return data;
}
export type StorageLocation = Awaited<ReturnType<typeof fetchLocations>>[number];

export const locationsQuery = queryOptions({
  queryKey: [...root, "locations"],
  queryFn: fetchLocations,
});

const ingredientSchema = z.object({
  id: z.string(),
  restaurantId: z.string(),
  code: z.string(),
  name: z.string(),
  category,
  baseUnit: unit,
  purchaseUnit: unit,
  unitsPerPurchase: z.number(),
  isActive: z.boolean(),
  baseUnitLocked: z.boolean(),
  branches: z.array(
    z.object({
      branchId: z.string(),
      minimumStock: z.number(),
      storageLocationId: z.string().nullable(),
      averageCost: z.number().nullable(),
    }),
  ),
});
export type Ingredient = z.infer<typeof ingredientSchema>;

export const ingredientsQuery = queryOptions({
  queryKey: [...root, "ingredients"],
  queryFn: async () => z.array(ingredientSchema).parse(await call("list_ingredients", {})),
});

const stockRowSchema = z.object({
  ingredientId: z.string(),
  code: z.string(),
  name: z.string(),
  category,
  unit,
  branchId: z.string(),
  minimum: z.number(),
  /** Null while a blind count hides them. */
  amounts: z
    .object({
      opening: z.number(),
      received: z.number(),
      released: z.number(),
      adjusted: z.number(),
      current: z.number(),
      places: z.array(z.object({ name: z.string(), quantity: z.number() })),
    })
    .nullable(),
  averageCost: z.number().nullable(),
  value: z.number().nullable(),
  status: z.enum(["ok", "low", "out", "counting"]),
});
export type StockRow = z.infer<typeof stockRowSchema>;

export function stockQuery(branch: string | null, location: string | null, from: string | null) {
  return queryOptions({
    queryKey: [...root, "stock", branch, location, from],
    queryFn: async () =>
      z.array(stockRowSchema).parse(
        await call("inventory_overview", {
          _branch_id: branch,
          _location_id: location,
          // Days start at midnight in Manila.
          _from: from && `${from}T00:00:00+08:00`,
        }),
      ),
  });
}

const movementSchema = z.object({
  id: z.number(),
  reference: z.string(),
  type: z.enum(movementTypes.map((item) => item.id)),
  branchId: z.string(),
  location: z.string().nullable(),
  ingredientId: z.string(),
  ingredient: z.string(),
  baseUnit: unit,
  enteredQuantity: z.number(),
  unit,
  quantity: z.number(),
  unitCost: z.number().nullable(),
  value: z.number().nullable(),
  occurredAt: z.string(),
  responsible: z.string(),
  approvedBy: z.string().nullable(),
  reason: z.string(),
  reverses: z.string().nullable(),
  reversedBy: z.string().nullable(),
  reversalPending: z.boolean(),
});
export type Movement = z.infer<typeof movementSchema>;

const PAGE_SIZE = 50;

export interface MovementFilters {
  branch?: string;
  location?: string;
  ingredient?: string;
  type?: MovementType;
}

export function movementsQuery(filters: MovementFilters) {
  return infiniteQueryOptions({
    queryKey: [...root, "movements", filters],
    initialPageParam: null as number | null,
    queryFn: async ({ pageParam }) =>
      z.array(movementSchema).parse(
        await call("list_stock_movements", {
          _branch_id: filters.branch ?? null,
          _location_id: filters.location ?? null,
          _ingredient_id: filters.ingredient ?? null,
          _type: filters.type ?? null,
          _before: pageParam,
          _limit: PAGE_SIZE,
        }),
      ),
    getNextPageParam: (page) => (page.length < PAGE_SIZE ? null : (page.at(-1)?.id ?? null)),
  });
}

const requestSchema = z.object({
  id: z.string(),
  reference: z.string(),
  kind: z.enum(["opening_balance", "adjustment", "reversal"]),
  branchId: z.string(),
  location: z.string(),
  ingredient: z.string(),
  baseUnit: unit,
  quantity: z.number(),
  unit,
  baseQuantity: z.number(),
  unitCost: z.number().nullable(),
  onHand: z.number().nullable(),
  reason: z.string(),
  status: z.enum(["pending", "approved", "rejected"]),
  requestedBy: z.string(),
  requestedAt: z.string(),
  reviewedBy: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  reviewNote: z.string().nullable(),
  reverses: z.string().nullable(),
  postedAs: z.string().nullable(),
  canReview: z.boolean(),
});
export type StockRequest = z.infer<typeof requestSchema>;

export const requestsQuery = queryOptions({
  queryKey: [...root, "requests"],
  queryFn: async () => z.array(requestSchema).parse(await call("list_stock_requests", {})),
});

const countStatus = z.enum(["draft", "submitted", "approved", "rejected", "cancelled"]);
export type CountStatus = z.infer<typeof countStatus>;

const countSummarySchema = z.object({
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  location: z.string(),
  countDate: z.string(),
  isBlind: z.boolean(),
  status: countStatus,
  countedBy: z.string(),
  isMine: z.boolean(),
  items: z.number(),
  counted: z.number(),
  canReview: z.boolean(),
});
export type CountSummary = z.infer<typeof countSummarySchema>;

export const countsQuery = queryOptions({
  queryKey: [...root, "counts"],
  queryFn: async () => z.array(countSummarySchema).parse(await call("list_stock_counts", {})),
});

const countLineSchema = z.object({
  ingredientId: z.string(),
  code: z.string(),
  name: z.string(),
  category,
  baseUnit: unit,
  purchaseUnit: unit,
  unitsPerPurchase: z.number(),
  enteredQuantity: z.number().nullable(),
  unit,
  counted: z.number().nullable(),
  expected: z.number().nullable(),
  variance: z.number().nullable(),
  varianceValue: z.number().nullable(),
  explanation: z.string().nullable(),
});
export type CountLine = z.infer<typeof countLineSchema>;

const countSchema = z.object({
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  location: z.string(),
  countDate: z.string(),
  isBlind: z.boolean(),
  status: countStatus,
  countedBy: z.string(),
  submittedAt: z.string().nullable(),
  reviewedBy: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  reviewNote: z.string().nullable(),
  expectedVisible: z.boolean(),
  canEdit: z.boolean(),
  canCancel: z.boolean(),
  canReview: z.boolean(),
  needsOtherApprover: z.boolean(),
  lines: z.array(countLineSchema),
});
export type StockCount = z.infer<typeof countSchema>;

/** Null when the count does not exist or is in a branch this person cannot open. */
export function countQuery(id: string) {
  return queryOptions({
    queryKey: [...root, "count", id],
    queryFn: async () => countSchema.nullable().parse(await call("get_stock_count", { _id: id })),
  });
}

export const pendingReviewsQuery = queryOptions({
  queryKey: [...root, "pending-reviews"],
  queryFn: async () => z.number().parse(await call("count_pending_stock_reviews", {})),
});

// ---------------------------------------------------------------- changing

export interface CountLineInput {
  ingredient_id: string;
  quantity: number | null;
  unit: CountLine["unit"];
  explanation: string;
}

const outcomeSchema = z.object({
  reference: z.string(),
  status: z.enum(["pending", "approved", "rejected"]),
});

/** Every change goes through a database function that checks the person, the branch and the rules. */
const actions = {
  saveIngredient: (item: Omit<Ingredient, "code" | "isActive" | "baseUnitLocked">) =>
    call("save_ingredient", {
      _id: item.id,
      _restaurant_id: item.restaurantId,
      _name: item.name,
      _category: item.category,
      _base_unit: item.baseUnit,
      _purchase_unit: item.purchaseUnit,
      _units_per_purchase: item.unitsPerPurchase,
      _branches: item.branches.map((branch) => ({
        branch_id: branch.branchId,
        minimum_stock: branch.minimumStock,
        storage_location_id: branch.storageLocationId,
      })),
    }),
  setIngredientActive: (input: { id: string; isActive: boolean }) =>
    call("set_ingredient_active", { _id: input.id, _is_active: input.isActive }),
  setCost: (input: {
    requestId: string;
    branchId: string;
    ingredientId: string;
    cost: number;
    unit: Ingredient["baseUnit"];
    reason: string;
  }) =>
    call("set_ingredient_cost", {
      _request_id: input.requestId,
      _branch_id: input.branchId,
      _ingredient_id: input.ingredientId,
      _unit_cost: input.cost,
      _unit: input.unit,
      _reason: input.reason,
    }),
  saveLocation: (input: { id: string; branchId: string; name: string }) =>
    call("save_storage_location", {
      _id: input.id,
      _branch_id: input.branchId,
      _name: input.name,
    }),
  setLocationActive: (input: { id: string; isActive: boolean }) =>
    call("set_storage_location_active", { _id: input.id, _is_active: input.isActive }),
  requestStock: async (input: {
    requestId: string;
    kind: "opening_balance" | "adjustment";
    branchId: string;
    locationId: string;
    ingredientId: string;
    quantity: number;
    unit: Ingredient["baseUnit"];
    cost: number | null;
    reason: string;
  }) =>
    outcomeSchema.parse(
      await call("submit_stock_request", {
        _id: input.requestId,
        _kind: input.kind,
        _branch_id: input.branchId,
        _location_id: input.locationId,
        _ingredient_id: input.ingredientId,
        _quantity: input.quantity,
        _unit: input.unit,
        _unit_cost: input.cost,
        _reason: input.reason,
      }),
    ),
  requestReversal: async (input: { requestId: string; movementId: number; reason: string }) =>
    outcomeSchema.parse(
      await call("request_stock_reversal", {
        _id: input.requestId,
        _movement_id: input.movementId,
        _reason: input.reason,
      }),
    ),
  reviewRequest: (input: { id: string; approve: boolean; note: string }) =>
    call("review_stock_request", { _id: input.id, _approve: input.approve, _note: input.note }),
  startCount: (input: {
    id: string;
    branchId: string;
    locationId: string;
    date: string;
    isBlind: boolean;
  }) =>
    call("start_stock_count", {
      _id: input.id,
      _branch_id: input.branchId,
      _location_id: input.locationId,
      _count_date: input.date,
      _is_blind: input.isBlind,
    }),
  submitCount: (input: { id: string; lines: CountLineInput[] }) =>
    call("save_stock_count", { _id: input.id, _lines: toJson(input.lines), _submit: true }),
  cancelCount: (id: string) => call("cancel_stock_count", { _id: id }),
  reviewCount: (input: {
    id: string;
    approve: boolean;
    note: string;
    explanations: Record<string, string>;
  }) =>
    call("review_stock_count", {
      _id: input.id,
      _approve: input.approve,
      _note: input.note,
      _explanations: input.explanations,
    }),
};

function toJson(lines: CountLineInput[]): Json {
  return lines.map((line) => ({ ...line }));
}

type Actions = typeof actions;

/** Runs one inventory action, then refreshes every inventory page and the audit log. */
export function useInventoryAction<Name extends keyof Actions>(name: Name) {
  const queryClient = useQueryClient();
  type Input = Parameters<Actions[Name]>[0];
  type Output = Awaited<ReturnType<Actions[Name]>>;
  const run = actions[name] as (input: Input) => Promise<Output>;
  return useMutation<Output, Error, Input>({
    mutationFn: run,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: root }),
        // Recipe costs follow ingredient costs.
        queryClient.invalidateQueries({ queryKey: ["kitchen"] }),
        queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
      ]),
  });
}

/** Saves count lines as they are typed. Runs one at a time, and leaves the open sheet alone. */
export function useAutosaveCount(id: string) {
  const queryClient = useQueryClient();
  return useMutation<unknown, Error, CountLineInput>({
    scope: { id: `count-${id}` },
    mutationFn: (line) =>
      call("save_stock_count", { _id: id, _lines: toJson([line]), _submit: false }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: root, refetchType: "none" }),
  });
}
