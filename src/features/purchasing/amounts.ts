import type { TaxMode } from "@/config/purchasing";

function centavos(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** The same totals the database computes, to show while a form is being filled in. */
export function documentTotals(
  lines: readonly { quantity: number; price: number }[],
  discount: number,
  taxMode: TaxMode,
  taxRatePct: number,
) {
  const subtotal = centavos(
    lines.reduce((sum, line) => sum + centavos(line.quantity * line.price), 0),
  );
  const net = centavos(subtotal - discount);
  const tax =
    taxMode === "added"
      ? centavos((net * taxRatePct) / 100)
      : taxMode === "included"
        ? centavos((net * taxRatePct) / (100 + taxRatePct))
        : 0;
  return { subtotal, discount, tax, total: centavos(taxMode === "added" ? net + tax : net) };
}

export function percentChange(from: number, to: number): number {
  return ((to - from) / from) * 100;
}
