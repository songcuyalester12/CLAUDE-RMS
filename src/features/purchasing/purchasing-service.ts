import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { stockUnits } from "@/config/inventory";
import { taxModes, type TaxMode } from "@/config/purchasing";
import { call } from "@/lib/database";
import type { StockUnit } from "@/lib/format";

/** Purchase requests, purchase orders, approvals and the purchasing overview. */
const root = ["purchasing"] as const;

const unit = z.enum(stockUnits.map((item) => item.id));
export const outcomeSchema = z.object({ reference: z.string(), status: z.string() });

export const requestStatus = z.enum(["draft", "pending", "approved", "rejected", "cancelled"]);
export const orderStatus = z.enum(["pending", "approved", "rejected", "cancelled", "completed"]);

const lastPurchaseSchema = z.object({ price: z.number(), usual: z.number() }).nullable();

export const historySchema = z.array(
  z.object({
    id: z.number(),
    at: z.string(),
    by: z.string(),
    action: z.string(),
    entity: z.string(),
    label: z.string().nullable(),
    approvedBy: z.string().nullable(),
    note: z.string().nullable(),
  }),
);
export type HistoryEntry = z.infer<typeof historySchema>[number];

// ---------------------------------------------------------------- requests

const requestSummarySchema = z.object({
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  supplier: z.string().nullable(),
  status: requestStatus,
  requiredDate: z.string().nullable(),
  total: z.number().nullable(),
  requestedBy: z.string(),
  createdAt: z.string(),
  items: z.array(z.string()),
  orderReference: z.string().nullable(),
});
export type RequestSummary = z.infer<typeof requestSummarySchema>;

export const requestsQuery = queryOptions({
  queryKey: [...root, "requests"],
  queryFn: async () =>
    z.array(requestSummarySchema).parse(await call("list_purchase_requests", {})),
});

const requestSchema = z.object({
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  supplierId: z.string().nullable(),
  supplier: z.string().nullable(),
  status: requestStatus,
  reason: z.string(),
  requiredDate: z.string().nullable(),
  total: z.number().nullable(),
  requestedBy: z.string(),
  submittedAt: z.string().nullable(),
  alertPct: z.number(),
  orderId: z.string().nullable(),
  orderReference: z.string().nullable(),
  isMine: z.boolean(),
  canReview: z.boolean(),
  canCancel: z.boolean(),
  canOrder: z.boolean(),
  history: historySchema,
  lines: z.array(
    z.object({
      ingredientId: z.string(),
      code: z.string(),
      name: z.string(),
      baseUnit: unit,
      quantity: z.number(),
      unit,
      unitFactor: z.number(),
      unitPrice: z.number().nullable(),
      stock: z.number().nullable(),
      lastPurchase: lastPurchaseSchema,
    }),
  ),
});
export type PurchaseRequest = z.infer<typeof requestSchema>;

/** Null when it does not exist or is in a branch this person cannot open. */
export function requestQuery(id: string) {
  return queryOptions({
    queryKey: [...root, "request", id],
    queryFn: async () =>
      requestSchema.nullable().parse(await call("get_purchase_request", { _id: id })),
  });
}

export interface PurchaseLineInput {
  ingredientId: string;
  quantity: number;
  unit: StockUnit;
  price: number;
}

function lineRows(lines: PurchaseLineInput[]) {
  return lines.map((line) => ({
    ingredient_id: line.ingredientId,
    quantity: line.quantity,
    unit: line.unit,
    price: line.price,
  }));
}

export interface RequestInput {
  id: string;
  branchId: string;
  supplierId: string | null;
  requiredDate: string | null;
  reason: string;
  lines: PurchaseLineInput[];
  submit: boolean;
}

export async function saveRequest(input: RequestInput) {
  return outcomeSchema.parse(
    await call("save_purchase_request", {
      _id: input.id,
      _branch_id: input.branchId,
      _supplier_id: input.supplierId,
      _required_date: input.requiredDate,
      _reason: input.reason,
      _lines: lineRows(input.lines),
      _submit: input.submit,
    }),
  );
}

export interface Decision {
  id: string;
  approve: boolean;
  note: string;
}
export interface ReasonInput {
  id: string;
  reason: string;
}

export const reviewRequest = (input: Decision) =>
  call("review_purchase_request", { _id: input.id, _approve: input.approve, _note: input.note });
export const cancelRequest = (input: ReasonInput) =>
  call("cancel_purchase_request", { _id: input.id, _reason: input.reason });

// ---------------------------------------------------------------- orders

const orderSummarySchema = z.object({
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  supplier: z.string(),
  status: orderStatus,
  expectedDate: z.string(),
  createdAt: z.string(),
  total: z.number().nullable(),
  items: z.array(z.string()),
  hasDeliveries: z.boolean(),
  deliveryWaiting: z.boolean(),
});
export type OrderSummary = z.infer<typeof orderSummarySchema>;

export const ordersQuery = queryOptions({
  queryKey: [...root, "orders"],
  queryFn: async () => z.array(orderSummarySchema).parse(await call("list_purchase_orders", {})),
});

const orderSchema = z.object({
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  supplierId: z.string(),
  supplier: z.string(),
  status: orderStatus,
  requestId: z.string(),
  requestReference: z.string(),
  expectedDate: z.string(),
  paymentTermsDays: z.number(),
  taxMode: z.enum(taxModes.map((mode) => mode.value)),
  taxRatePct: z.number(),
  amounts: z
    .object({
      subtotal: z.number(),
      discount: z.number(),
      tax: z.number(),
      total: z.number(),
    })
    .nullable(),
  createdBy: z.string(),
  createdAt: z.string(),
  closeReason: z.string().nullable(),
  alertPct: z.number(),
  quantityTolerancePct: z.number(),
  priceTolerancePct: z.number(),
  canReview: z.boolean(),
  canEdit: z.boolean(),
  canClose: z.boolean(),
  canReceive: z.boolean(),
  orderedByMe: z.boolean(),
  history: historySchema,
  deliveries: z.array(
    z.object({
      id: z.string(),
      reference: z.string(),
      documentNo: z.string(),
      status: z.enum(["pending", "posted", "rejected", "reversed"]),
      receivedAt: z.string(),
    }),
  ),
  lines: z.array(
    z.object({
      ingredientId: z.string(),
      code: z.string(),
      name: z.string(),
      baseUnit: unit,
      quantity: z.number(),
      unit,
      unitFactor: z.number(),
      unitPrice: z.number().nullable(),
      accepted: z.number(),
      outstanding: z.number(),
      storageLocationId: z.string().nullable(),
      requested: z.object({ quantity: z.number(), unit, unitPrice: z.number() }).nullable(),
      lastPurchase: lastPurchaseSchema,
    }),
  ),
});
export type PurchaseOrder = z.infer<typeof orderSchema>;

export function orderQuery(id: string) {
  return queryOptions({
    queryKey: [...root, "order", id],
    queryFn: async () =>
      orderSchema.nullable().parse(await call("get_purchase_order", { _id: id })),
  });
}

export interface OrderInput {
  id: string;
  requestId: string;
  supplierId: string;
  expectedDate: string;
  paymentTermsDays: number;
  discount: number;
  taxMode: TaxMode;
  lines: PurchaseLineInput[];
  /** Why an existing order changes. Null for a new order. */
  reason: string | null;
}

export async function saveOrder(input: OrderInput) {
  return outcomeSchema.parse(
    await call("save_purchase_order", {
      _id: input.id,
      _request_id: input.requestId,
      _supplier_id: input.supplierId,
      _expected_date: input.expectedDate,
      _payment_terms_days: input.paymentTermsDays,
      _discount: input.discount,
      _tax_mode: input.taxMode,
      _lines: lineRows(input.lines),
      _reason: input.reason,
    }),
  );
}
export const reviewOrder = (input: Decision) =>
  call("review_purchase_order", { _id: input.id, _approve: input.approve, _note: input.note });
export const closeOrder = (input: ReasonInput) =>
  call("close_purchase_order", { _id: input.id, _reason: input.reason });

// ---------------------------------------------------------------- approvals and overview

const approvalSchema = z.object({
  kind: z.enum(["request", "order", "delivery", "payment"]),
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  title: z.string(),
  amount: z.number().nullable(),
  madeBy: z.string(),
  madeAt: z.string(),
  canReview: z.boolean(),
});
export type PendingApproval = z.infer<typeof approvalSchema>;

export const approvalsQuery = queryOptions({
  queryKey: [...root, "approvals"],
  queryFn: async () => z.array(approvalSchema).parse(await call("list_purchase_approvals", {})),
});

export const pendingApprovalsQuery = queryOptions({
  queryKey: [...root, "pending-count"],
  queryFn: async () => z.number().parse(await call("count_pending_purchase_approvals", {})),
});

export const issueSchema = z.object({
  code: z.enum(["over", "short", "rejected", "price", "same_person", "no_photo", "tax"]),
  item: z.string().optional(),
  expected: z.number().optional(),
  actual: z.number().optional(),
  unit: unit.optional(),
});
export type DeliveryIssue = z.infer<typeof issueSchema>;

const overviewSchema = z.object({
  today: z.number(),
  month: z.number(),
  pendingApprovals: z.number(),
  openOrders: z.number(),
  lateOrders: z.number(),
  owed: z.number(),
  overdue: z.number(),
  overdueBills: z.number(),
  priceIncreases: z.array(
    z.object({
      receiptId: z.string(),
      ingredient: z.string(),
      unit,
      supplier: z.string(),
      price: z.number(),
      usual: z.number(),
      at: z.string(),
    }),
  ),
  discrepancies: z.array(
    z.object({
      id: z.string(),
      reference: z.string(),
      supplier: z.string(),
      at: z.string(),
      status: z.string(),
      issues: z.array(issueSchema),
    }),
  ),
  topSuppliers: z.array(z.object({ id: z.string(), name: z.string(), total: z.number() })),
});
export type PurchasingOverview = z.infer<typeof overviewSchema>;

export function overviewQuery(branch: string | null) {
  return queryOptions({
    queryKey: [...root, "overview", branch],
    queryFn: async () =>
      overviewSchema.parse(await call("purchasing_overview", { _branch_id: branch })),
  });
}
