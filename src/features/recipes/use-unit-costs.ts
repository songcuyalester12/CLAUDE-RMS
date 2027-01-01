import { useQuery } from "@tanstack/react-query";

import { useAccess } from "@/features/access/access-context";
import { useBranches } from "@/features/inventory/use-branches";
import { costsQuery } from "./recipes-service";

export interface BranchCosts {
  branchId: string;
  /** The branch name when the restaurant has several, otherwise null. */
  label: string | null;
  unitCosts: Record<string, number>;
  estimated: ReadonlySet<string>;
}

/** Today's ingredient costs in each branch of a restaurant. Empty for people who may not see costs. */
export function useUnitCosts(restaurantId: string | null): BranchCosts[] {
  const { can } = useAccess();
  const { branches, labelOf } = useBranches();
  const enabled = can("costing.view");
  const { data: costs } = useQuery({ ...costsQuery, enabled });
  if (!enabled || !costs) return [];
  const own = branches.filter((branch) => branch.restaurantId === restaurantId);
  return own.map((branch) => {
    const rows = costs.filter((cost) => cost.branchId === branch.id);
    return {
      branchId: branch.id,
      label: own.length > 1 ? labelOf(branch.id) : null,
      unitCosts: Object.fromEntries(rows.map((row) => [row.ingredientId, row.unitCost])),
      estimated: new Set(rows.filter((row) => row.estimated).map((row) => row.ingredientId)),
    };
  });
}
