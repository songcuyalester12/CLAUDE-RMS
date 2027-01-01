import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { stockUnits } from "@/config/inventory";
import {
  historySchema,
  outcomeSchema,
  type Decision,
  type ReasonInput,
} from "@/features/purchasing/purchasing-service";
import { call } from "@/lib/database";
import type { StockUnit } from "@/lib/format";

/** Recipes and their versions, production batches and portion checks. */
const root = ["kitchen", "recipes"] as const;

const unit = z.enum(stockUnits.map((item) => item.id));
const recipeKind = z.enum(["menu", "batch"]);
export type RecipeKind = z.infer<typeof recipeKind>;
const recipeStatus = z.enum(["draft", "pending", "approved", "replaced", "rejected", "cancelled"]);
export type RecipeStatus = z.infer<typeof recipeStatus>;

// ---------------------------------------------------------------- recipes

const summarySchema = z.object({
  id: z.string(),
  reference: z.string(),
  restaurantId: z.string(),
  kind: recipeKind,
  menuItemId: z.string().nullable(),
  outputId: z.string().nullable(),
  /** The menu item or prepared item it makes. */
  subject: z.string(),
  outputBaseUnit: unit.nullable(),
  current: z
    .object({
      versionId: z.string(),
      version: z.number(),
      name: z.string(),
      approvedAt: z.string(),
      servings: z.number().nullable(),
      servingSize: z.number().nullable(),
      servingUnit: unit.nullable(),
      /** How many standard servings each menu size uses. */
      sizes: z.record(z.string(), z.number()),
      tolerancePct: z.number(),
      outputQuantity: z.number().nullable(),
      outputUnit: unit.nullable(),
    })
    .nullable(),
  open: z.object({ versionId: z.string(), version: z.number(), status: recipeStatus }).nullable(),
});
export type RecipeSummary = z.infer<typeof summarySchema>;

export const recipesQuery = queryOptions({
  queryKey: [...root, "list"],
  queryFn: async () => z.array(summarySchema).parse(await call("list_recipes", {})),
});

const recipeLineSchema = z.object({
  ingredientId: z.string(),
  name: z.string(),
  code: z.string(),
  baseUnit: unit,
  quantity: z.number(),
  unit,
  lossPct: z.number(),
  /** What leaves stock, in the ingredient's stock unit. */
  baseQuantity: z.number(),
  isPackaging: z.boolean(),
  takeoutOnly: z.boolean(),
  isActive: z.boolean(),
  recipeId: z.string().nullable(),
});
export type RecipeLine = z.infer<typeof recipeLineSchema>;

const versionSchema = z.object({
  id: z.string(),
  version: z.number(),
  status: recipeStatus,
  name: z.string(),
  servings: z.number().nullable(),
  servingSize: z.number().nullable(),
  servingUnit: unit.nullable(),
  sizes: z.record(z.string(), z.number()),
  outputQuantity: z.number().nullable(),
  outputUnit: unit.nullable(),
  outputBase: z.number().nullable(),
  cookingYieldPct: z.number(),
  tolerancePct: z.number(),
  instructions: z.string().nullable(),
  changeNote: z.string().nullable(),
  createdBy: z.string().nullable(),
  submittedAt: z.string().nullable(),
  reviewedBy: z.string().nullable(),
  reviewNote: z.string().nullable(),
  approvedAt: z.string().nullable(),
  replacedAt: z.string().nullable(),
  canReview: z.boolean(),
  canEdit: z.boolean(),
  canCancel: z.boolean(),
  /** Null for people who may not see costs, and for versions that were never approved. */
  costWhenApproved: z
    .array(
      z.object({
        branchId: z.string(),
        food: z.number().nullable(),
        packagingDineIn: z.number().nullable(),
        packagingTakeout: z.number().nullable(),
        missing: z.array(z.string()),
        unitCosts: z.record(z.string(), z.number().nullable()),
      }),
    )
    .nullable(),
  lines: z.array(recipeLineSchema),
});
export type RecipeVersion = z.infer<typeof versionSchema>;

const recipeSchema = z.object({
  id: z.string(),
  reference: z.string(),
  restaurantId: z.string(),
  kind: recipeKind,
  menuItemId: z.string().nullable(),
  outputId: z.string().nullable(),
  subject: z.string(),
  outputBaseUnit: unit.nullable(),
  sizes: z.array(z.object({ id: z.string(), name: z.string() })),
  usedIn: z.array(z.object({ id: z.string(), subject: z.string() })),
  canManage: z.boolean(),
  history: historySchema,
  versions: z.array(versionSchema),
});
export type Recipe = z.infer<typeof recipeSchema>;

/** Null when it does not exist, or belongs to a restaurant this person cannot open. */
export function recipeQuery(id: string) {
  return queryOptions({
    queryKey: [...root, "recipe", id],
    queryFn: async () => recipeSchema.nullable().parse(await call("get_recipe", { _id: id })),
  });
}

const costSchema = z.object({
  branchId: z.string(),
  ingredientId: z.string(),
  unitCost: z.number(),
  /** From its approved recipe, because none is in stock. */
  estimated: z.boolean(),
});
export type IngredientCost = z.infer<typeof costSchema>;

/** Today's cost of one stock unit of every ingredient. Empty for people who may not see costs. */
export const costsQuery = queryOptions({
  queryKey: [...root, "ingredient-costs"],
  queryFn: async () => z.array(costSchema).parse(await call("list_ingredient_costs", {})),
});

export interface RecipeInput {
  versionId: string;
  recipeId: string;
  restaurantId: string;
  kind: RecipeKind;
  menuItemId: string | null;
  outputId: string | null;
  name: string;
  servings: number | null;
  servingSize: number | null;
  servingUnit: StockUnit | null;
  sizes: Record<string, number>;
  outputQuantity: number | null;
  outputUnit: StockUnit | null;
  cookingYieldPct: number;
  tolerancePct: number;
  instructions: string;
  changeNote: string;
  lines: {
    ingredientId: string;
    quantity: number;
    unit: StockUnit;
    lossPct: number;
    isPackaging: boolean;
    takeoutOnly: boolean;
  }[];
  submit: boolean;
}

export async function saveRecipe(input: RecipeInput) {
  return outcomeSchema.extend({ version: z.number() }).parse(
    await call("save_recipe", {
      _version_id: input.versionId,
      _recipe_id: input.recipeId,
      _details: {
        restaurant_id: input.restaurantId,
        kind: input.kind,
        menu_item_id: input.menuItemId,
        output_ingredient_id: input.outputId,
        name: input.name,
        servings: input.servings,
        serving_size: input.servingSize,
        serving_unit: input.servingUnit,
        sizes: input.sizes,
        output_quantity: input.outputQuantity,
        output_unit: input.outputUnit,
        cooking_yield_pct: input.cookingYieldPct,
        tolerance_pct: input.tolerancePct,
        instructions: input.instructions,
        change_note: input.changeNote,
      },
      _lines: input.lines.map((line) => ({
        ingredient_id: line.ingredientId,
        quantity: line.quantity,
        unit: line.unit,
        loss_pct: line.lossPct,
        is_packaging: line.isPackaging,
        takeout_only: line.takeoutOnly,
      })),
      _submit: input.submit,
    }),
  );
}
export const reviewRecipe = (input: Decision) =>
  call("review_recipe", { _version_id: input.id, _approve: input.approve, _note: input.note });
export const cancelRecipeVersion = (id: string) =>
  call("cancel_recipe_version", { _version_id: id });

// ---------------------------------------------------------------- approvals

const approvalSchema = z.object({
  kind: z.enum(["recipe", "batch"]),
  id: z.string(),
  decisionId: z.string(),
  reference: z.string(),
  branchId: z.string().nullable(),
  restaurantId: z.string(),
  title: z.string(),
  note: z.string(),
  madeBy: z.string(),
  madeAt: z.string(),
  canReview: z.boolean(),
});
export type RecipeApproval = z.infer<typeof approvalSchema>;

export const recipeApprovalsQuery = queryOptions({
  queryKey: [...root, "approvals"],
  queryFn: async () => z.array(approvalSchema).parse(await call("list_recipe_approvals", {})),
});
export const waitingRecipesQuery = queryOptions({
  queryKey: [...root, "waiting"],
  queryFn: async () => z.number().parse(await call("count_recipe_approvals", {})),
});

// ---------------------------------------------------------------- batches

const batchStatus = z.enum(["pending", "posted", "rejected", "reversed"]);
export type BatchStatus = z.infer<typeof batchStatus>;

const batchIssueSchema = z.object({
  code: z.enum(["yield", "used"]),
  item: z.string(),
  expected: z.number(),
  actual: z.number(),
  unit,
});
export type BatchIssue = z.infer<typeof batchIssueSchema>;

const batchSummarySchema = z.object({
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  item: z.string(),
  unit,
  expected: z.number(),
  actual: z.number(),
  status: batchStatus,
  issues: z.array(batchIssueSchema),
  producedBy: z.string(),
  producedAt: z.string(),
  cost: z.number().nullable(),
});
export type BatchSummary = z.infer<typeof batchSummarySchema>;

export const batchesQuery = queryOptions({
  queryKey: [...root, "batches"],
  queryFn: async () => z.array(batchSummarySchema).parse(await call("list_production_batches", {})),
});

const batchSchema = z.object({
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  recipeId: z.string(),
  recipeReference: z.string(),
  version: z.number(),
  item: z.string(),
  unit,
  batches: z.number(),
  expected: z.number(),
  actual: z.number(),
  tolerancePct: z.number(),
  location: z.string(),
  expiryDate: z.string().nullable(),
  /** One serving in the stock unit, when the recipe says how big a serving is. */
  servingBase: z.number().nullable(),
  servingSize: z.number().nullable(),
  servingUnit: unit.nullable(),
  remarks: z.string().nullable(),
  issues: z.array(batchIssueSchema),
  status: batchStatus,
  producedBy: z.string(),
  producedAt: z.string(),
  reviewedBy: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  reviewNote: z.string().nullable(),
  reversedBy: z.string().nullable(),
  reversedAt: z.string().nullable(),
  reversalReason: z.string().nullable(),
  cost: z.number().nullable(),
  canReview: z.boolean(),
  canReverse: z.boolean(),
  movement: z.string().nullable(),
  lines: z.array(
    z.object({
      ingredientId: z.string(),
      name: z.string(),
      unit,
      expected: z.number(),
      used: z.number(),
      location: z.string().nullable(),
      unitCost: z.number().nullable(),
    }),
  ),
});
export type Batch = z.infer<typeof batchSchema>;

export function batchQuery(id: string) {
  return queryOptions({
    queryKey: [...root, "batch", id],
    queryFn: async () =>
      batchSchema.nullable().parse(await call("get_production_batch", { _id: id })),
  });
}

const planSchema = z.object({
  recipeId: z.string(),
  reference: z.string(),
  version: z.number(),
  instructions: z.string().nullable(),
  outputBase: z.number(),
  outputQuantity: z.number(),
  outputUnit: unit,
  tolerancePct: z.number(),
  output: z.object({
    name: z.string(),
    baseUnit: unit,
    purchaseUnit: unit,
    unitsPerPurchase: z.number(),
    locationId: z.string().nullable(),
  }),
  locations: z.array(z.object({ id: z.string(), name: z.string() })),
  lines: z.array(
    z.object({
      ingredientId: z.string(),
      name: z.string(),
      baseUnit: unit,
      purchaseUnit: unit,
      unitsPerPurchase: z.number(),
      unit,
      /** For one batch, in `unit`, with the preparation loss added. */
      quantity: z.number(),
      baseQuantity: z.number(),
      /** Null for people who may not see stock. */
      stock: z.number().nullable(),
      locationId: z.string().nullable(),
    }),
  ),
});
export type BatchPlan = z.infer<typeof planSchema>;

/** What one batch needs, and where it is kept. Null when the recipe is not approved. */
export function planQuery(recipeId: string, branchId: string) {
  return queryOptions({
    queryKey: [...root, "plan", recipeId, branchId],
    queryFn: async () =>
      planSchema
        .nullable()
        .parse(await call("get_production_plan", { _recipe_id: recipeId, _branch_id: branchId })),
  });
}

export async function recordBatch(input: {
  id: string;
  recipeId: string;
  branchId: string;
  batches: number;
  actual: number;
  unit: StockUnit;
  locationId: string;
  expiryDate: string | null;
  remarks: string;
  lines: { ingredientId: string; quantity: number; unit: StockUnit; locationId: string | null }[];
}) {
  return outcomeSchema.parse(
    await call("record_production", {
      _id: input.id,
      _recipe_id: input.recipeId,
      _branch_id: input.branchId,
      _batches: input.batches,
      _actual_quantity: input.actual,
      _unit: input.unit,
      _location_id: input.locationId,
      _expiry_date: input.expiryDate,
      _remarks: input.remarks,
      _lines: input.lines.map((line) => ({
        ingredient_id: line.ingredientId,
        quantity: line.quantity,
        unit: line.unit,
        storage_location_id: line.locationId,
      })),
    }),
  );
}
export const reviewBatch = (input: Decision) =>
  call("review_production", { _id: input.id, _approve: input.approve, _note: input.note });
export const reverseBatch = (input: ReasonInput) =>
  call("reverse_production", { _id: input.id, _reason: input.reason });

// ---------------------------------------------------------------- portion checks

export const alertSchema = z.object({
  /** Too big at least 3 times in 7 days, by item or by person, or one portion very far off. */
  kind: z.enum(["item", "person", "far"]),
  name: z.string(),
  branchId: z.string(),
  times: z.number(),
  pct: z.number(),
});
export type PortionAlert = z.infer<typeof alertSchema>;

const portionSchema = z.object({
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  item: z.string(),
  standard: z.number(),
  actual: z.number(),
  unit,
  tolerancePct: z.number(),
  variancePct: z.number(),
  isOutside: z.boolean(),
  costVariance: z.number().nullable(),
  reason: z.string().nullable(),
  responsible: z.string(),
  checkedBy: z.string(),
  checkedAt: z.string(),
  isVoid: z.boolean(),
  voidReason: z.string().nullable(),
  canVoid: z.boolean(),
});
export type PortionCheck = z.infer<typeof portionSchema>;

export function portionsQuery(branchId: string | null, from: string, to: string) {
  return queryOptions({
    queryKey: [...root, "portions", branchId, from, to],
    queryFn: async () =>
      z
        .object({ alerts: z.array(alertSchema), checks: z.array(portionSchema) })
        .parse(await call("list_portion_checks", { _branch_id: branchId, _from: from, _to: to })),
  });
}

export function staffQuery(branchId: string) {
  return queryOptions({
    queryKey: [...root, "staff", branchId],
    queryFn: async () =>
      z
        .array(z.object({ id: z.string(), name: z.string() }))
        .parse(await call("list_branch_staff", { _branch_id: branchId })),
  });
}

export async function recordPortion(input: {
  id: string;
  branchId: string;
  sizeId: string;
  actual: number;
  responsibleId: string;
  reason: string;
}) {
  return z.object({ reference: z.string(), isOutside: z.boolean(), variancePct: z.number() }).parse(
    await call("record_portion_check", {
      _id: input.id,
      _branch_id: input.branchId,
      _size_id: input.sizeId,
      _actual: input.actual,
      _responsible_id: input.responsibleId,
      _reason: input.reason,
    }),
  );
}
export const voidPortion = (input: ReasonInput) =>
  call("void_portion_check", { _id: input.id, _reason: input.reason });
