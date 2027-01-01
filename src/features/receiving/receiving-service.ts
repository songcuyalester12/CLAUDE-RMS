import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { stockUnits } from "@/config/inventory";
import {
  documentTypes,
  itemConditions,
  taxModes,
  type DocumentType,
  type ItemCondition,
  type TaxMode,
} from "@/config/purchasing";
import {
  issueSchema,
  outcomeSchema,
  type Decision,
  type ReasonInput,
} from "@/features/purchasing/purchasing-service";
import { call } from "@/lib/database";

/** Deliveries. Posting one adds its accepted quantities to stock and creates the supplier's bill. */
const root = ["purchasing"] as const;

const unit = z.enum(stockUnits.map((item) => item.id));
const status = z.enum(["pending", "posted", "rejected", "reversed"]);
export type DeliveryStatus = z.infer<typeof status>;

const deliverySummarySchema = z.object({
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  supplier: z.string(),
  orderReference: z.string(),
  documentNo: z.string(),
  status,
  receivedAt: z.string(),
  receivedBy: z.string(),
  issues: z.array(issueSchema),
  total: z.number().nullable(),
});
export type DeliverySummary = z.infer<typeof deliverySummarySchema>;

export const deliveriesQuery = queryOptions({
  queryKey: [...root, "deliveries"],
  queryFn: async () => z.array(deliverySummarySchema).parse(await call("list_stock_receipts", {})),
});

const deliverySchema = z.object({
  id: z.string(),
  reference: z.string(),
  branchId: z.string(),
  supplierId: z.string(),
  supplier: z.string(),
  orderId: z.string(),
  orderReference: z.string(),
  documentType: z.enum(documentTypes.map((type) => type.value)),
  documentNo: z.string(),
  documentDate: z.string(),
  dueDate: z.string(),
  isFinal: z.boolean(),
  documentPath: z.string().nullable(),
  hasDocument: z.boolean(),
  remarks: z.string().nullable(),
  issues: z.array(issueSchema),
  status,
  receivedBy: z.string(),
  receivedAt: z.string(),
  reviewedBy: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  reviewNote: z.string().nullable(),
  reversedBy: z.string().nullable(),
  reversedAt: z.string().nullable(),
  reversalReason: z.string().nullable(),
  taxMode: z.enum(taxModes.map((mode) => mode.value)),
  amounts: z
    .object({
      subtotal: z.number(),
      discount: z.number(),
      tax: z.number(),
      total: z.number(),
      paid: z.number(),
    })
    .nullable(),
  canReview: z.boolean(),
  canReverse: z.boolean(),
  lines: z.array(
    z.object({
      ingredientId: z.string(),
      name: z.string(),
      baseUnit: unit,
      expected: z.number(),
      delivered: z.number(),
      rejected: z.number(),
      accepted: z.number(),
      unit,
      unitFactor: z.number(),
      prices: z
        .object({ unitPrice: z.number(), netCost: z.number(), orderNetCost: z.number() })
        .nullable(),
      location: z.string().nullable(),
      expiryDate: z.string().nullable(),
      condition: z.enum(itemConditions.map((item) => item.value)),
      remarks: z.string().nullable(),
      movement: z.string().nullable(),
    }),
  ),
});
export type Delivery = z.infer<typeof deliverySchema>;

export function deliveryQuery(id: string) {
  return queryOptions({
    queryKey: [...root, "delivery", id],
    queryFn: async () =>
      deliverySchema.nullable().parse(await call("get_stock_receipt", { _id: id })),
  });
}

export interface DeliveryInput {
  id: string;
  orderId: string;
  documentType: DocumentType;
  documentNo: string;
  documentDate: string;
  discount: number;
  taxMode: TaxMode;
  isFinal: boolean;
  documentPath: string | null;
  remarks: string;
  lines: {
    ingredientId: string;
    delivered: number;
    rejected: number;
    price: number;
    locationId: string | null;
    expiryDate: string | null;
    condition: ItemCondition;
    remarks: string;
  }[];
}

export async function recordDelivery(input: DeliveryInput) {
  return outcomeSchema.parse(
    await call("record_stock_receipt", {
      _id: input.id,
      _order_id: input.orderId,
      _document_type: input.documentType,
      _document_no: input.documentNo,
      _document_date: input.documentDate,
      _discount: input.discount,
      _tax_mode: input.taxMode,
      _is_final: input.isFinal,
      _document_path: input.documentPath,
      _remarks: input.remarks,
      _lines: input.lines.map((line) => ({
        ingredient_id: line.ingredientId,
        delivered: line.delivered,
        rejected: line.rejected,
        price: line.price,
        storage_location_id: line.locationId,
        expiry_date: line.expiryDate,
        condition: line.condition,
        remarks: line.remarks,
      })),
    }),
  );
}
export const reviewDelivery = (input: Decision) =>
  call("review_stock_receipt", { _id: input.id, _approve: input.approve, _note: input.note });
export const reverseDelivery = (input: ReasonInput) =>
  call("reverse_stock_receipt", { _id: input.id, _reason: input.reason });
