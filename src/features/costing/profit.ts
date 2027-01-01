import { includedTax, type TaxSettings } from "@/lib/tax";

export interface CostInput {
  /** What the customer pays, VAT included. Null when there is no approved price. */
  price: number | null;
  tax: TaxSettings;
  /** Null when an ingredient cost is missing. A missing cost is never zero. */
  food: number | null;
  packaging: number | null;
  targetPct: number;
}

/** What one item earns after its ingredients and packaging, before rent, wages and other expenses. */
export function profitability({ price, tax, food, packaging, targetPct }: CostInput) {
  const net = price === null ? null : price - includedTax(price, tax);
  const direct = food === null || packaging === null ? null : food + packaging;
  const share = (cost: number | null) =>
    cost === null || net === null || net <= 0 ? null : (cost / net) * 100;
  const foodPct = share(food);
  const vat = tax.registration === "vat" ? 1 + tax.vatRatePct / 100 : 1;
  return {
    net,
    direct,
    foodPct,
    directPct: share(direct),
    contribution: net === null || direct === null ? null : net - direct,
    // The lowest whole peso that meets the target.
    recommendedPrice: food === null ? null : Math.ceil((food / (targetPct / 100)) * vat - 0.000001),
    overTarget: foodPct !== null && foodPct > targetPct + 0.005,
  };
}
export type Profitability = ReturnType<typeof profitability>;
