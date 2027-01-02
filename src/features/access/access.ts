import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import type { ModuleId } from "@/config/modules";
import { roles, type RoleId } from "@/config/roles";
import { supabase } from "@/integrations/supabase/client";

const roleSchema = z.enum(roles.map((role) => role.id));

const branchSchema = z.object({
  id: z.string(),
  name: z.string(),
  isActive: z.boolean(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  tax: z.object({ registration: z.enum(["vat", "non-vat"]), vatRatePct: z.number() }),
  targetFoodCostPct: z.number(),
  wastageLimitPct: z.number(),
});

const accessSchema = z.object({
  userId: z.string(),
  fullName: z.string(),
  username: z.string().nullable(),
  isActive: z.boolean(),
  mustChangePassword: z.boolean(),
  role: roleSchema,
  /** Which roles may open each module, as the database enforces it. */
  permissions: z.record(z.string(), z.array(roleSchema)),
  /** Which roles may do each action, such as approving a stock count. */
  actions: z.record(z.string(), z.array(roleSchema)),
  branches: z.array(branchSchema),
});

export type AccessBranch = z.infer<typeof branchSchema>;
export type Access = z.infer<typeof accessSchema>;

export const accessKey = ["access"] as const;

/** The signed-in person's role, branches and permissions. Null when they have no employee record. */
export function accessQuery(userId: string) {
  return queryOptions({
    queryKey: [...accessKey, userId],
    queryFn: async (): Promise<Access | null> => {
      const { data, error } = await supabase.rpc("get_my_access");
      if (error) throw error;
      return data === null ? null : accessSchema.parse(data);
    },
    staleTime: 30_000,
  });
}

export function canOpen(access: Access, moduleId: ModuleId, role: RoleId): boolean {
  return access.permissions[moduleId]?.includes(role) ?? false;
}

export type Action =
  | "inventory.manage"
  | "inventory.view_costs"
  | "inventory.change_costs"
  | "inventory.adjust"
  | "inventory.count"
  | "inventory.approve"
  | "suppliers.manage"
  | "purchasing.view_prices"
  | "purchasing.request"
  | "purchasing.order"
  | "receiving.record"
  | "payments.record"
  | "menu.manage"
  | "menu.approve"
  | "recipes.manage"
  | "recipes.approve"
  | "production.record"
  | "production.approve"
  | "portions.record"
  | "portions.void"
  | "costing.view"
  | "pos.order"
  | "pos.pay"
  | "pos.manage"
  | "pos.kitchen"
  | "staff_meal.record"
  | "wastage.record"
  | "attendance.clock"
  | "attendance.manage"
  | "payroll.manage";

/** "Ricardo's Cuisine", or "Ricardo's Cuisine, Main Branch" once a restaurant has several. */
export function branchLabel(branch: AccessBranch, all: readonly AccessBranch[]): string {
  const siblings = all.filter((other) => other.restaurantId === branch.restaurantId);
  return siblings.length > 1 ? `${branch.restaurantName}, ${branch.name}` : branch.restaurantName;
}
