import { menuKindName, menuStatusName } from "@/config/menu";
import { productionRules } from "@/features/settings/kitchen-rules-service";
import { categoryName, movementName } from "@/config/inventory";
import { taxModes } from "@/config/purchasing";
import { roles } from "@/config/roles";
import { pesoExact } from "@/lib/format";
import type { AuditEntry } from "./audit-service";

const actions: Record<string, string> = {
  created: "Added",
  updated: "Changed",
  deactivated: "Deactivated",
  reactivated: "Reactivated",
  password_reset: "Reset the password of",
  password_changed: "Changed own password:",
  cost_changed: "Changed the cost of",
  requested: "Sent",
  approved: "Approved",
  rejected: "Rejected",
  started: "Started",
  submitted: "Submitted",
  cancelled: "Cancelled",
  matched: "Placed, within its approved request:",
  closed: "Closed",
  posted: "Recorded",
  paid: "Recorded as paid:",
  reversed: "Reversed",
  voided: "Left out",
};

export const entities = [
  { id: "restaurant", label: "Restaurants", one: "restaurant" },
  { id: "branch", label: "Branches", one: "branch" },
  { id: "settings", label: "Settings", one: "settings of" },
  { id: "employee", label: "Employees", one: "employee" },
  { id: "ingredient", label: "Ingredients", one: "ingredient" },
  { id: "storage_location", label: "Storage locations", one: "storage location" },
  { id: "stock_request", label: "Stock requests", one: "stock request" },
  { id: "stock_count", label: "Stock counts", one: "stock count" },
  { id: "supplier", label: "Suppliers", one: "supplier" },
  { id: "purchase_request", label: "Purchase requests", one: "purchase request" },
  { id: "purchase_order", label: "Purchase orders", one: "purchase order" },
  { id: "stock_receipt", label: "Deliveries", one: "delivery" },
  { id: "supplier_payment", label: "Supplier payments", one: "supplier payment" },
  { id: "payment_method", label: "Payment methods", one: "payment method" },
  { id: "menu_category", label: "Menu categories", one: "menu category" },
  { id: "menu_item", label: "Menu items", one: "menu item" },
  { id: "menu_price", label: "Menu prices", one: "menu price" },
  { id: "recipe", label: "Recipes", one: "recipe" },
  { id: "production_batch", label: "Production batches", one: "production batch" },
  { id: "portion_check", label: "Portion checks", one: "portion check" },
] as const;

const fields: Record<string, string> = {
  name: "Name",
  address: "Address",
  is_active: "Active",
  tax_registration: "Tax",
  vat_rate_pct: "VAT rate (%)",
  target_food_cost_pct: "Target food cost (%)",
  wastage_limit_pct: "Wastage limit (%)",
  full_name: "Full name",
  username: "Username",
  role: "Role",
  branches: "Branches",
  code: "Code",
  category: "Category",
  base_unit: "Counted in",
  purchase_unit: "Bought in",
  units_per_purchase: "Conversion",
  minimum_stock: "Minimum stock",
  storage_location: "Storage location",
  average_cost: "Average cost",
  cost_unit: "Cost is per",
  reason: "Reason",
  kind: "Type",
  ingredient: "Ingredient",
  quantity: "Quantity",
  reverses: "Reverses",
  requested_by: "Requested by",
  review_note: "Note",
  posted_as: "Recorded as",
  count_date: "Count date",
  blind_count: "Blind count",
  items_counted: "Items counted",
  items_changed: "Items corrected",
  counted_by: "Counted by",
  variance_value: "Peso difference",
  contact_person: "Contact person",
  phone: "Contact number",
  payment_terms_days: "Days to pay",
  products: "Products supplied",
  supplier: "Supplier",
  required_date: "Needed by",
  expected_date: "Expected delivery",
  total: "Total",
  discount: "Discount",
  tax_mode: "VAT",
  tax: "VAT amount",
  items: "Items",
  request: "From request",
  order: "Purchase order",
  approved_by: "Approved by",
  status: "Status",
  document_no: "Document number",
  due_date: "Payment due",
  received_by: "Received by",
  issues: "Differences from the order",
  amount: "Amount",
  payment_method: "Payment method",
  payment_reference: "Reference number",
  paid_on: "Date paid",
  note: "Note",
  bills: "Bills",
  needs_reference: "Needs a reference number",
  price_alert_pct: "Price alert (%)",
  quantity_tolerance_pct: "Quantity difference allowed (%)",
  price_tolerance_pct: "Price difference allowed (%)",
  approval_limits: "Approval limits",
  menu_kind: "Type of menu item",
  menu_category: "Menu category",
  menu_status: "Menu status",
  description: "Description",
  photo: "Has a photo",
  dine_in: "Dine-in",
  takeout: "Takeout",
  sizes: "Sizes",
  add_ons: "Add-ons",
  combo_items: "Combo includes",
  menu_item: "Menu item",
  selling_prices: "Selling prices",
  recipe_name: "Recipe name",
  recipe_for: "Recipe makes",
  recipe_version: "Version",
  servings: "Servings made",
  serving_size: "Size of one serving",
  makes: "Finished quantity",
  cooking_yield_pct: "Cooking yield (%)",
  tolerance_pct: "Difference allowed (%)",
  size_servings: "Servings per size",
  ingredients: "Ingredients",
  packaging: "Packaging",
  instructions: "Preparation steps",
  made_by: "Made by",
  prepared_item: "Prepared item",
  batches: "Batches made",
  expected_quantity: "Expected quantity",
  actual_quantity: "Actual quantity",
  yield_pct: "Production yield (%)",
  batch_cost: "Cost of the batch",
  produced_by: "Produced by",
  ingredients_used: "Ingredients used",
  standard_portion: "Standard portion",
  actual_portion: "Measured portion",
  variance_pct: "Difference (%)",
  responsible: "Served by",
  portion_tolerance_pct: "Portion difference allowed (%)",
  yield_tolerance_pct: "Batch difference allowed (%)",
  production_rule: "Batches need approval",
};

const pesoFields = new Set([
  "average_cost",
  "variance_value",
  "total",
  "discount",
  "tax",
  "amount",
  "batch_cost",
]);

const issueNames: Record<string, string> = {
  over: "More accepted than ordered",
  short: "Less than ordered",
  rejected: "Items rejected",
  price: "Different price",
  same_person: "Ordered and received by one person",
  no_photo: "No photo",
  tax: "VAT differs from the order",
};

/** Turns "manager, purchase: ₱10,000.00" into words the owner uses. */
function limitName(line: string): string {
  const role = roles.find((item) => line.startsWith(`${item.id}, `));
  const named = role ? line.replace(role.id, role.name) : line;
  return named.replace(", purchase:", ", purchases:").replace(", payment:", ", payments:");
}

export function entryTitle(entry: AuditEntry): string {
  const action = actions[entry.action] ?? entry.action;
  if (entry.action.startsWith("password")) return `${action} ${entry.entity_label ?? ""}`.trim();
  const entity = entities.find((item) => item.id === entry.entity)?.one ?? entry.entity;
  return `${action} ${entity} ${entry.entity_label ?? ""}`.trim();
}

function show(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (key === "issues" && Array.isArray(value)) {
    return value.map((code) => issueNames[String(code)] ?? String(code)).join("; ");
  }
  if (key === "approval_limits" && Array.isArray(value)) {
    return value.map((line) => limitName(String(line))).join("; ") || "Only the owner approves";
  }
  if (key === "menu_kind") return menuKindName(String(value));
  if (key === "menu_status") return menuStatusName(String(value));
  if (key === "production_rule")
    return productionRules.find((rule) => rule.value === value)?.label ?? String(value);
  if (key === "tax_mode") return taxModes.find((mode) => mode.value === value)?.label ?? "None";
  if (Array.isArray(value)) return value.length ? value.join("; ") : "None";
  if (key === "role") return roles.find((role) => role.id === value)?.name ?? String(value);
  if (key === "tax_registration") return value === "vat" ? "VAT" : "Non-VAT";
  if (key === "category") return categoryName(String(value));
  if (key === "kind") return movementName(String(value));
  if (pesoFields.has(key) && typeof value === "number") {
    return pesoExact(value);
  }
  return String(value);
}

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
}

/** One line per changed field. `before` is null when the record was just added. */
export function entryChanges(entry: AuditEntry) {
  const before = entry.old_values === null ? null : toRecord(entry.old_values);
  return Object.entries(toRecord(entry.new_values)).map(([key, value]) => {
    const after = show(key, value);
    const previous = before && key in before ? show(key, before[key]) : null;
    // Details that only explain the change, such as its reason, have nothing to compare.
    return { label: fields[key] ?? key, before: previous === after ? null : previous, after };
  });
}
