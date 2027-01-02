/**
 * The price of a sale taken without internet. It follows pos_price_lines and pos_totals in the
 * database, so the customer pays the same as with internet. There is no manager discount offline.
 */
export interface Tax {
  vatRegistered: boolean;
  vatRate: number;
  servicePct: number;
}

export interface PriceLine {
  id: string;
  price: number;
  regularPrice: number | null;
  isCombo: boolean;
  /** A senior citizen or PWD eats this serving. */
  discounted: boolean;
}

export type Applied = "none" | "promo" | "statutory";

const centavos = (amount: number) => Math.round(amount * 100);
/** Half a centavo goes up, as in the database. The small extra undoes binary rounding. */
const round = (value: number) => Math.floor(value + 0.5 + 1e-7);

export function priceSale(lines: readonly PriceLine[], tax: Tax, orderType: "dine_in" | "takeout") {
  const priced = lines.map((line) => {
    const list = centavos(line.price);
    const base = centavos(line.regularPrice ?? line.price);
    // Bundles are already discounted, so a card does not lower them further.
    const statutory =
      line.discounted && !line.isCombo
        ? round(tax.vatRegistered ? (base * 80) / (100 + tax.vatRate) : (base * 80) / 100)
        : null;
    const charged = statutory === null ? list : Math.min(list, statutory);
    const exempt = charged < list && charged === statutory;
    const vat =
      !tax.vatRegistered || exempt ? 0 : round((charged * tax.vatRate) / (100 + tax.vatRate));
    const applied: Applied = exempt ? "statutory" : line.discounted ? "promo" : "none";
    return { id: line.id, list, charged, vat, applied };
  });
  const sum = (pick: (line: (typeof priced)[number]) => number) =>
    priced.reduce((total, line) => total + pick(line), 0);
  const due = sum((line) => line.charged);
  const service = orderType === "dine_in" ? round((due * tax.servicePct) / 100) : 0;
  return {
    lines: priced.map((line) => ({
      id: line.id,
      amount: line.charged / 100,
      vat: line.vat / 100,
      applied: line.applied,
    })),
    subtotal: sum((line) => line.list) / 100,
    discount: sum((line) => line.list - line.charged) / 100,
    vat: sum((line) => line.vat) / 100,
    service: service / 100,
    total: (due + service) / 100,
  };
}
