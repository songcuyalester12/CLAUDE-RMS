import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { stockUnits } from "@/config/inventory";
import { roles, type RoleId } from "@/config/roles";
import {
  outcomeSchema,
  type Decision,
  type ReasonInput,
} from "@/features/purchasing/purchasing-service";
import { call } from "@/lib/database";

/** Suppliers, their prices, their bills and payments, and the rules the owner sets for them. */
const root = ["purchasing"] as const;

const supplierSchema = z.object({
  id: z.string(),
  restaurantId: z.string(),
  code: z.string(),
  name: z.string(),
  contactPerson: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  paymentTermsDays: z.number(),
  isActive: z.boolean(),
  products: z.array(z.object({ id: z.string(), name: z.string() })),
  /** Null for people who may not see prices. */
  balance: z.number().nullable(),
  overdue: z.number().nullable(),
});
export type Supplier = z.infer<typeof supplierSchema>;

export const suppliersQuery = queryOptions({
  queryKey: [...root, "suppliers"],
  queryFn: async () => z.array(supplierSchema).parse(await call("list_suppliers", {})),
});

export interface SupplierInput {
  id: string;
  restaurantId: string;
  name: string;
  contactPerson: string;
  phone: string;
  address: string;
  paymentTermsDays: number;
  ingredientIds: string[];
}

export const saveSupplier = (input: SupplierInput) =>
  call("save_supplier", {
    _id: input.id,
    _restaurant_id: input.restaurantId,
    _name: input.name,
    _contact_person: input.contactPerson,
    _phone: input.phone,
    _address: input.address,
    _payment_terms_days: input.paymentTermsDays,
    _ingredient_ids: input.ingredientIds,
  });
export const setSupplierActive = (input: { id: string; isActive: boolean }) =>
  call("set_supplier_active", { _id: input.id, _is_active: input.isActive });

// ---------------------------------------------------------------- prices, always per stock unit

const priceSchema = z.object({
  ingredientId: z.string(),
  code: z.string(),
  name: z.string(),
  unit: z.enum(stockUnits.map((item) => item.id)),
  branchId: z.string(),
  latest: z.number(),
  latestAt: z.string(),
  previous: z.number().nullable(),
  /** Average of the 180 days before the latest purchase. The alert compares with this. */
  usual: z.number().nullable(),
  average: z.number(),
  lowest: z.number(),
  alert: z.boolean(),
  suppliers: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      latest: z.number(),
      latestAt: z.string(),
      average: z.number(),
      lowest: z.number(),
    }),
  ),
  history: z.array(
    z.object({
      receiptId: z.string(),
      at: z.string(),
      supplier: z.string(),
      price: z.number(),
      quantity: z.number(),
    }),
  ),
});
export type IngredientPrice = z.infer<typeof priceSchema>;

export const pricesQuery = queryOptions({
  queryKey: [...root, "prices"],
  queryFn: async () => z.array(priceSchema).parse(await call("list_purchase_prices", {})),
});

// ---------------------------------------------------------------- bills and payments

const billSchema = z.object({
  id: z.string(),
  reference: z.string(),
  documentNo: z.string(),
  documentDate: z.string(),
  dueDate: z.string(),
  receivedAt: z.string(),
  branchId: z.string(),
  supplierId: z.string(),
  supplier: z.string(),
  orderReference: z.string(),
  total: z.number(),
  paid: z.number(),
  /** In payments that wait for approval or are approved but not paid yet. */
  waiting: z.number(),
  outstanding: z.number(),
  payable: z.number(),
  overdue: z.boolean(),
});
export type Bill = z.infer<typeof billSchema>;

export function billsQuery(supplierId: string | null) {
  return queryOptions({
    queryKey: [...root, "bills", supplierId],
    queryFn: async () =>
      z.array(billSchema).parse(await call("list_supplier_bills", { _supplier_id: supplierId })),
  });
}

const paymentSchema = z.object({
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  supplierId: z.string(),
  supplier: z.string(),
  method: z.string(),
  needsReference: z.boolean(),
  amount: z.number(),
  note: z.string().nullable(),
  status: z.enum(["pending", "approved", "paid", "rejected", "cancelled", "reversed"]),
  requestedBy: z.string(),
  requestedAt: z.string(),
  reviewedBy: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  reviewNote: z.string().nullable(),
  paidBy: z.string().nullable(),
  paidOn: z.string().nullable(),
  paymentReference: z.string().nullable(),
  proofPath: z.string().nullable(),
  reversedBy: z.string().nullable(),
  reversedAt: z.string().nullable(),
  reversalReason: z.string().nullable(),
  bills: z.array(z.object({ receiptId: z.string(), documentNo: z.string(), amount: z.number() })),
  canReview: z.boolean(),
  canCancel: z.boolean(),
  canComplete: z.boolean(),
  canReverse: z.boolean(),
});
export type SupplierPayment = z.infer<typeof paymentSchema>;

export const paymentsQuery = queryOptions({
  queryKey: [...root, "payments"],
  queryFn: async () => z.array(paymentSchema).parse(await call("list_supplier_payments", {})),
});

export async function requestPayment(input: {
  id: string;
  branchId: string;
  supplierId: string;
  methodId: string;
  note: string;
  bills: { receiptId: string; amount: number }[];
}) {
  return outcomeSchema.parse(
    await call("request_supplier_payment", {
      _id: input.id,
      _branch_id: input.branchId,
      _supplier_id: input.supplierId,
      _method_id: input.methodId,
      _note: input.note,
      _lines: input.bills.map((bill) => ({ receipt_id: bill.receiptId, amount: bill.amount })),
    }),
  );
}
export const reviewPayment = (input: Decision) =>
  call("review_supplier_payment", { _id: input.id, _approve: input.approve, _note: input.note });
export const cancelPayment = (input: ReasonInput) =>
  call("cancel_supplier_payment", { _id: input.id, _reason: input.reason });
export const reversePayment = (input: ReasonInput) =>
  call("reverse_supplier_payment", { _id: input.id, _reason: input.reason });
export const completePayment = (input: {
  id: string;
  paidOn: string;
  reference: string;
  proofPath: string | null;
}) =>
  call("complete_supplier_payment", {
    _id: input.id,
    _paid_on: input.paidOn,
    _payment_reference: input.reference,
    _proof_path: input.proofPath,
  });

// ---------------------------------------------------------------- the owner's rules

const purposeSchema = z.enum(["purchase", "payment"]);
export type ApprovalPurpose = z.infer<typeof purposeSchema>;

const rulesSchema = z.object({
  restaurantId: z.string(),
  priceAlertPct: z.number(),
  quantityTolerancePct: z.number(),
  priceTolerancePct: z.number(),
  /** A role that is missing may not approve. A null amount means no limit. */
  limits: z.array(
    z.object({
      role: z.enum(roles.map((role) => role.id)),
      purpose: purposeSchema,
      maxAmount: z.number().nullable(),
    }),
  ),
  methods: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      needsReference: z.boolean(),
      isActive: z.boolean(),
    }),
  ),
});
export type PurchasingRules = z.infer<typeof rulesSchema>;
export type PaymentMethod = PurchasingRules["methods"][number];

export const rulesQuery = queryOptions({
  queryKey: [...root, "rules"],
  queryFn: async () => z.array(rulesSchema).parse(await call("list_purchasing_rules", {})),
});

export const saveRules = (input: {
  restaurantId: string;
  priceAlertPct: number;
  quantityTolerancePct: number;
  priceTolerancePct: number;
  limits: { role: RoleId; purpose: ApprovalPurpose; maxAmount: number | null }[];
}) =>
  call("save_purchasing_rules", {
    _restaurant_id: input.restaurantId,
    _price_alert_pct: input.priceAlertPct,
    _quantity_tolerance_pct: input.quantityTolerancePct,
    _price_tolerance_pct: input.priceTolerancePct,
    _limits: input.limits.map((limit) => ({
      role: limit.role,
      purpose: limit.purpose,
      max_amount: limit.maxAmount,
    })),
  });
export const saveMethod = (input: PaymentMethod & { restaurantId: string }) =>
  call("save_payment_method", {
    _id: input.id,
    _restaurant_id: input.restaurantId,
    _name: input.name,
    _needs_reference: input.needsReference,
    _is_active: input.isActive,
  });
