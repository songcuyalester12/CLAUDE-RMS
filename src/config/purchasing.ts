/** Display names for the fixed lists the purchasing records use. The ids match the database. */
export const taxModes = [
  { value: "none", label: "No VAT on the invoice" },
  { value: "included", label: "Prices already include VAT" },
  { value: "added", label: "VAT is added to the prices" },
] as const;
export type TaxMode = (typeof taxModes)[number]["value"];

export const documentTypes = [
  { value: "invoice", label: "Supplier invoice" },
  { value: "delivery_receipt", label: "Delivery receipt" },
] as const;
export type DocumentType = (typeof documentTypes)[number]["value"];

export const itemConditions = [
  { value: "good", label: "Good" },
  { value: "near_expiry", label: "Near expiry" },
  { value: "damaged", label: "Damaged" },
  { value: "spoiled", label: "Spoiled" },
  { value: "wrong_item", label: "Wrong item" },
] as const;
export type ItemCondition = (typeof itemConditions)[number]["value"];

export function termsText(days: number): string {
  return days === 0 ? "Cash on delivery" : `${days} days`;
}
