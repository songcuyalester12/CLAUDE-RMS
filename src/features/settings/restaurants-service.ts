import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";

import { accessKey } from "@/features/access/access";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { friendlyError } from "@/lib/errors";

const restaurantsKey = ["restaurants"] as const;

async function fetchRestaurants() {
  const { data, error } = await supabase
    .from("restaurants")
    .select(
      "id, name, is_active, restaurant_settings(tax_registration, vat_rate_pct, target_food_cost_pct, wastage_limit_pct), branches(id, name, address, is_active)",
    )
    .order("created_at")
    .order("created_at", { referencedTable: "branches" });
  if (error) throw error;
  return data;
}

export const restaurantsQuery = queryOptions({
  queryKey: restaurantsKey,
  queryFn: fetchRestaurants,
});

export type Restaurant = Awaited<ReturnType<typeof fetchRestaurants>>[number];
export type Branch = Restaurant["branches"][number];

type Tables = Database["public"]["Tables"];

export type RestaurantChange =
  | { type: "add-restaurant"; name: string; branchName: string; address: string }
  | {
      type: "edit-restaurant";
      id: string;
      name: string;
      settings: Required<
        Pick<
          Tables["restaurant_settings"]["Update"],
          "tax_registration" | "vat_rate_pct" | "target_food_cost_pct" | "wastage_limit_pct"
        >
      >;
    }
  | { type: "restaurant-active"; id: string; isActive: boolean }
  | { type: "add-branch"; restaurantId: string; name: string; address: string }
  | { type: "edit-branch"; id: string; name: string; address: string }
  | { type: "branch-active"; id: string; isActive: boolean };

const DUPLICATE_RESTAURANT = "A restaurant with this name already exists.";
const DUPLICATE_BRANCH = "This restaurant already has a branch with this name.";

async function save(change: RestaurantChange): Promise<void> {
  switch (change.type) {
    case "add-restaurant": {
      const { error } = await supabase.rpc("create_restaurant", {
        _name: change.name,
        _branch_name: change.branchName,
        _address: change.address,
      });
      if (error) throw friendlyError(error, DUPLICATE_RESTAURANT);
      return;
    }
    case "edit-restaurant": {
      const renamed = await supabase
        .from("restaurants")
        .update({ name: change.name.trim() })
        .eq("id", change.id);
      if (renamed.error) throw friendlyError(renamed.error, DUPLICATE_RESTAURANT);
      const settings = await supabase
        .from("restaurant_settings")
        .update(change.settings)
        .eq("restaurant_id", change.id);
      if (settings.error) throw friendlyError(settings.error, DUPLICATE_RESTAURANT);
      return;
    }
    case "restaurant-active": {
      const { error } = await supabase
        .from("restaurants")
        .update({ is_active: change.isActive })
        .eq("id", change.id);
      if (error) throw friendlyError(error, DUPLICATE_RESTAURANT);
      return;
    }
    case "add-branch": {
      const { error } = await supabase.from("branches").insert({
        restaurant_id: change.restaurantId,
        name: change.name.trim(),
        address: change.address.trim() || null,
      });
      if (error) throw friendlyError(error, DUPLICATE_BRANCH);
      return;
    }
    case "edit-branch": {
      const { error } = await supabase
        .from("branches")
        .update({ name: change.name.trim(), address: change.address.trim() || null })
        .eq("id", change.id);
      if (error) throw friendlyError(error, DUPLICATE_BRANCH);
      return;
    }
    case "branch-active": {
      const { error } = await supabase
        .from("branches")
        .update({ is_active: change.isActive })
        .eq("id", change.id);
      if (error) throw friendlyError(error, DUPLICATE_BRANCH);
    }
  }
}

/** Saves one change, then refreshes this page and every screen that shows branches. */
export function useSaveRestaurant() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: save,
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: restaurantsKey }),
        queryClient.invalidateQueries({ queryKey: accessKey }),
        queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
        // A new restaurant starts with its own purchasing rules.
        queryClient.invalidateQueries({ queryKey: ["purchasing"] }),
      ]);
      await router.invalidate();
    },
  });
}
