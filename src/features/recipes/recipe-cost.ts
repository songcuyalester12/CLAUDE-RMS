import { metricFactor } from "@/features/inventory/units";
import type { StockUnit } from "@/lib/format";

export interface CostedLine {
  ingredientId: string;
  name: string;
  /** What leaves stock, in the ingredient's stock unit. */
  baseQuantity: number;
  isPackaging: boolean;
  takeoutOnly: boolean;
}

/** Usable quantity to stock quantity: 1.6 kg after losing 20% to trimming takes 2 kg from stock. */
export function stockQuantity(usable: number, factor: number, lossPct: number): number {
  return Math.round(((usable * factor) / (1 - lossPct / 100)) * 1_000_000) / 1_000_000;
}

/**
 * Cost of a whole recipe, the same way the database does it, so a form can show it while typing.
 * `unitCosts` is per stock unit. A total with a missing cost is null, never a number that is too low.
 */
export function recipeCost(
  lines: readonly CostedLine[],
  unitCosts: Readonly<Record<string, number | null | undefined>>,
) {
  const total = (included: (line: CostedLine) => boolean): number | null => {
    let sum = 0;
    for (const line of lines.filter(included)) {
      const cost = unitCosts[line.ingredientId];
      if (!cost) return null;
      sum += line.baseQuantity * cost;
    }
    return sum;
  };
  return {
    food: total((line) => !line.isPackaging),
    /** Per item sold, not per recipe. */
    packagingDineIn: total((line) => line.isPackaging && !line.takeoutOnly),
    packagingTakeout: total((line) => line.isPackaging),
    missing: lines.filter((line) => !unitCosts[line.ingredientId]).map((line) => line.name),
  };
}

/**
 * How much finished product to expect, in kg or L, from what goes in and the cooking yield.
 * Counts 1 L as 1 kg. Null when nothing is measured by weight or volume.
 */
export function expectedFinish(
  parts: readonly { quantity: number; unit: StockUnit }[],
  cookingYieldPct: number,
): number | null {
  let sum = 0;
  for (const part of parts) {
    const factor = metricFactor("kg", part.unit) ?? metricFactor("L", part.unit);
    if (factor) sum += part.quantity * factor;
  }
  return sum > 0 ? Math.round(sum * (cookingYieldPct / 100) * 10_000) / 10_000 : null;
}
