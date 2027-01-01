const wholeNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const quantityNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** ₱12,345 — the only way money is written in the app. */
export function peso(amount: number): string {
  const rounded = Math.round(amount);
  return `${rounded < 0 ? "-" : ""}₱${wholeNumber.format(Math.abs(rounded))}`;
}

/** ₱1.2M or ₱45K, for chart axes. */
export function pesoShort(amount: number): string {
  if (Math.abs(amount) >= 1_000_000) return `₱${quantityNumber.format(amount / 1_000_000)}M`;
  if (Math.abs(amount) >= 1_000) return `₱${wholeNumber.format(amount / 1_000)}K`;
  return `₱${wholeNumber.format(amount)}`;
}

export function percent(value: number, digits = 1): string {
  return `${value.toFixed(digits)}%`;
}

export function count(value: number): string {
  return wholeNumber.format(value);
}

/** The only units used for stock. */
export type StockUnit = "kg" | "g" | "L" | "mL" | "pcs" | "pack" | "box" | "sack";

const exactNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const centavos = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const unitCostNumber = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

/** Keeps a number and its unit on one line. */
const NBSP = "\u00a0";

/** 1,250.5 kg, exactly as recorded, for stock records. */
export function exactQuantity(value: number, unit: StockUnit): string {
  return `${exactNumber.format(value)}${NBSP}${unit}`;
}

/** +5 kg or -5 kg, for movements and variances. */
export function signedQuantity(value: number, unit: StockUnit): string {
  return `${value > 0 ? "+" : ""}${exactQuantity(value, unit)}`;
}

/** ₱1,250.75, for records that must match to the centavo. */
export function pesoExact(amount: number): string {
  const text = centavos.format(Math.abs(amount));
  return `${amount < 0 && text !== "0.00" ? "-" : ""}₱${text}`;
}

/** ₱0.0525 per g. Small units need more than two decimals. */
export function unitCost(amount: number, unit: StockUnit): string {
  return `₱${unitCostNumber.format(amount)} per${NBSP}${unit}`;
}

export function quantity(value: number, unit: StockUnit): string {
  return `${quantityNumber.format(value)} ${unit}`;
}
