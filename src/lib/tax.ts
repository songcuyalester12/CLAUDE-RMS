/** How one restaurant is taxed. Prices always include the tax. */
export interface TaxSettings {
  registration: "vat" | "non-vat";
  /** VAT rate in percent. Ignored for non-VAT businesses. */
  vatRatePct: number;
}

/** VAT contained in an amount the customer paid: 112 at 12% holds 12. Zero for non-VAT. */
export function includedTax(amount: number, tax: TaxSettings): number {
  if (tax.registration === "non-vat") return 0;
  return (amount * tax.vatRatePct) / (100 + tax.vatRatePct);
}
