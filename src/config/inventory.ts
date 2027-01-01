import type { StockUnit } from "@/lib/format";

/** Display names for the fixed lists the database uses. The ids match its enum values. */
export const stockUnits = [
  { id: "kg", name: "Kilograms (kg)", one: "kg" },
  { id: "g", name: "Grams (g)", one: "g" },
  { id: "L", name: "Liters (L)", one: "liter" },
  { id: "mL", name: "Milliliters (mL)", one: "mL" },
  { id: "pcs", name: "Pieces", one: "piece" },
  { id: "pack", name: "Packs", one: "pack" },
  { id: "box", name: "Boxes", one: "box" },
  { id: "sack", name: "Sacks", one: "sack" },
] as const satisfies readonly { id: StockUnit; name: string; one: string }[];

export function unitWord(id: StockUnit): string {
  return stockUnits.find((unit) => unit.id === id)?.one ?? id;
}

export const ingredientCategories = [
  { id: "meat", name: "Meat" },
  { id: "seafood", name: "Seafood" },
  { id: "vegetables", name: "Vegetables" },
  { id: "rice", name: "Rice" },
  { id: "dry_goods", name: "Dry goods" },
  { id: "spices", name: "Spices" },
  { id: "dairy_eggs", name: "Dairy and eggs" },
  { id: "beverages", name: "Beverages" },
  { id: "prepared", name: "Prepared items" },
  { id: "packaging", name: "Packaging" },
  { id: "cleaning", name: "Cleaning supplies" },
  { id: "other", name: "Other" },
] as const;

export type CategoryId = (typeof ingredientCategories)[number]["id"];

export function categoryName(id: string): string {
  return ingredientCategories.find((category) => category.id === id)?.name ?? id;
}

export const movementTypes = [
  { id: "opening_balance", name: "Opening stock" },
  { id: "adjustment", name: "Adjustment" },
  { id: "count_adjustment", name: "Count adjustment" },
  { id: "receiving", name: "Received" },
  { id: "production", name: "Made in a batch" },
  { id: "transfer_in", name: "Transfer in" },
  { id: "transfer_out", name: "Transfer out" },
  { id: "consumption", name: "Used" },
  { id: "wastage", name: "Wastage" },
  { id: "cost_change", name: "Cost change" },
  { id: "reversal", name: "Reversal" },
] as const;

export type MovementType = (typeof movementTypes)[number]["id"];

export function movementName(id: string): string {
  return movementTypes.find((type) => type.id === id)?.name ?? id;
}
