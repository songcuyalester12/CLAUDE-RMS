import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { friendlyError } from "@/lib/errors";

type ProductionRule = Database["public"]["Enums"]["production_rule"];

export const productionRules = [
  { value: "difference", label: "Only when it differs from the recipe" },
  { value: "always", label: "Always" },
  { value: "never", label: "Never, only flag differences" },
] as const satisfies { value: ProductionRule; label: string }[];

export interface KitchenRules {
  restaurantId: string;
  portionTolerancePct: number;
  yieldTolerancePct: number;
  productionRule: ProductionRule;
}

export const kitchenRulesQuery = queryOptions({
  queryKey: ["kitchen", "rules"],
  queryFn: async (): Promise<KitchenRules[]> => {
    const { data, error } = await supabase
      .from("restaurant_settings")
      .select("restaurant_id, portion_tolerance_pct, yield_tolerance_pct, production_rule");
    if (error) throw error;
    return data.map((row) => ({
      restaurantId: row.restaurant_id,
      portionTolerancePct: row.portion_tolerance_pct,
      yieldTolerancePct: row.yield_tolerance_pct,
      productionRule: row.production_rule,
    }));
  },
});

/** The database allows this to the owner only, and logs what changed. */
export async function saveKitchenRules(rules: KitchenRules): Promise<void> {
  const { error } = await supabase
    .from("restaurant_settings")
    .update({
      portion_tolerance_pct: rules.portionTolerancePct,
      yield_tolerance_pct: rules.yieldTolerancePct,
      production_rule: rules.productionRule,
    })
    .eq("restaurant_id", rules.restaurantId);
  if (error) throw friendlyError(error, "The rules could not be saved.");
}
