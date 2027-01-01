import { useQuery } from "@tanstack/react-query";

import { useAccess } from "@/features/access/access-context";
import { menuQuery, sizeLabel, type MenuItem } from "@/features/menu/menu-service";
import { menuCostsQuery, type MenuCost } from "./costing-service";
import { profitability, type Profitability } from "./profit";

export interface CostRow extends MenuCost, Profitability {
  key: string;
  item: MenuItem;
  label: string;
  targetPct: number;
  /** Takeout packaging when the item can be taken out, because that is the higher cost. */
  packaging: number | null;
  /** Why there is no food cost percentage. Null when there is one. */
  problem: string | null;
}

function problemOf(row: MenuCost, item: MenuItem): string | null {
  if (row.noRecipe.length > 0) {
    return item.kind === "combo"
      ? `No approved recipe for ${row.noRecipe.join(", ")}`
      : "No approved recipe";
  }
  if (row.missing.length > 0) return `Cost missing: ${row.missing.join(", ")}`;
  if (row.price === null) return "No selling price";
  return null;
}

/** Cost, price and profit of every menu item and size, per branch. Empty for people who may not see costs. */
export function useMenuCosts(): CostRow[] {
  const { access, can } = useAccess();
  const enabled = can("costing.view");
  const { data: menu } = useQuery({ ...menuQuery, enabled });
  const { data: costs } = useQuery({ ...menuCostsQuery, enabled });
  if (!enabled || !menu || !costs) return [];

  return costs.flatMap((row) => {
    const item = menu.items.find((entry) => entry.id === row.itemId);
    const branch = access.branches.find((entry) => entry.id === row.branchId);
    if (!item || !branch) return [];
    const packaging = item.takeout ? row.packagingTakeout : row.packagingDineIn;
    return [
      {
        ...row,
        ...profitability({
          price: row.price,
          tax: branch.tax,
          food: row.food,
          packaging,
          targetPct: item.targetPct,
        }),
        key: `${row.sizeId}-${row.branchId}`,
        item,
        label: sizeLabel(item, row.sizeId),
        targetPct: item.targetPct,
        packaging,
        problem: problemOf(row, item),
      },
    ];
  });
}
