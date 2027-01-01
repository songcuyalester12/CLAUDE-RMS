import type { StockUnit } from "@/lib/format";

export interface UnitSetup {
  baseUnit: StockUnit;
  purchaseUnit: StockUnit;
  /** How many base units one purchase unit holds. */
  unitsPerPurchase: number;
}

const metric: Partial<Record<StockUnit, { other: StockUnit; factor: number }>> = {
  kg: { other: "g", factor: 0.001 },
  g: { other: "kg", factor: 1000 },
  L: { other: "mL", factor: 0.001 },
  mL: { other: "L", factor: 1000 },
};

/** The fixed conversion between two units, or null when the ingredient has to say. */
export function metricFactor(base: StockUnit, unit: StockUnit): number | null {
  if (base === unit) return 1;
  const pair = metric[base];
  return pair?.other === unit ? pair.factor : null;
}

/** How many base units one `unit` is worth. The database repeats this and has the final say. */
export function unitFactor(item: UnitSetup, unit: StockUnit): number | null {
  return (
    metricFactor(item.baseUnit, unit) ?? (unit === item.purchaseUnit ? item.unitsPerPurchase : null)
  );
}

export function usableUnits(item: UnitSetup): StockUnit[] {
  const other = metric[item.baseUnit]?.other;
  return [...new Set([item.baseUnit, ...(other ? [other] : []), item.purchaseUnit])];
}

export function toBase(item: UnitSetup, amount: number, unit: StockUnit): number | null {
  const factor = unitFactor(item, unit);
  return factor === null ? null : Math.round(amount * factor * 10_000) / 10_000;
}
