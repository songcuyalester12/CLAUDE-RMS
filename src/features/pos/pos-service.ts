/** Orders, payment and the manager's checks. Every rule is enforced by the database. */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { call } from "@/lib/database";
import { methods, type Method } from "./payments";

const root = ["pos"] as const;
/** Other devices change orders too, so the screens ask again on their own. */
const live = 15_000;

const menuSchema = z.array(
  z.object({
    sizeId: z.string(),
    itemId: z.string(),
    name: z.string(),
    sizeName: z.string(),
    category: z.string(),
    price: z.number(),
    regularPrice: z.number().nullable(),
    dineIn: z.boolean(),
    takeout: z.boolean(),
  }),
);
export type SellableSize = z.infer<typeof menuSchema>[number];

export function dishName(dish: SellableSize): string {
  return dish.sizeName === "Regular" ? dish.name : `${dish.name} (${dish.sizeName})`;
}

const orderTypeSchema = z.enum(["dine_in", "takeout"]);
export type OrderType = z.infer<typeof orderTypeSchema>;
const statusSchema = z.enum(["open", "paid", "cancelled"]);

const orderSchema = z.object({
  id: z.string(),
  reference: z.string(),
  orderType: orderTypeSchema,
  tableNo: z.string().nullable(),
  status: statusSchema,
  total: z.number().nullable(),
  vat: z.number().nullable(),
  discount: z.number().nullable(),
  received: z.number().nullable(),
  method: z.enum([...methods, "mixed"]).nullable(),
  serviceCharge: z.number(),
  managerDiscount: z.number(),
  managerReason: z.string().nullable(),
  payments: z.array(
    z.object({ method: z.enum(methods), amount: z.number(), reference: z.string().nullable() }),
  ),
  paymentReference: z.string().nullable(),
  refund: z.number(),
  paidAt: z.string().nullable(),
  cancelWaiting: z.boolean(),
  lines: z.array(
    z.object({
      id: z.string(),
      sizeId: z.string(),
      name: z.string(),
      price: z.number(),
      regularPrice: z.number().nullable(),
      sent: z.boolean(),
      cancelled: z.boolean(),
      ready: z.boolean(),
      amount: z.number().nullable(),
      applied: z.enum(["none", "promo", "statutory", "manager"]).nullable(),
    }),
  ),
});
export type Order = z.infer<typeof orderSchema>;

const orderListSchema = z.array(
  z.object({
    id: z.string(),
    reference: z.string(),
    orderType: orderTypeSchema,
    tableNo: z.string().nullable(),
    status: statusSchema,
    count: z.number(),
    unsent: z.number(),
    ready: z.number(),
    paidAt: z.string().nullable(),
    refund: z.number(),
  }),
);

const quoteSchema = z.object({
  lines: z.array(z.object({ id: z.string(), amount: z.number(), applied: z.string() })),
  subtotal: z.number(),
  discount: z.number(),
  vat: z.number(),
  service: z.number(),
  total: z.number(),
});

const overviewSchema = z.object({
  waiting: z.array(
    z.object({
      id: z.string(),
      reference: z.string(),
      tableNo: z.string().nullable(),
      paid: z.boolean(),
      reason: z.string(),
      requestedBy: z.string(),
      requestedAt: z.string(),
      mine: z.boolean(),
      items: z.array(z.string()),
    }),
  ),
  warnings: z.array(
    z.object({
      id: z.number(),
      reference: z.string(),
      kind: z.enum(["shortage", "no_recipe", "inactive", "not_returned"]),
      item: z.string().nullable(),
      ingredient: z.string().nullable(),
      quantity: z.number().nullable(),
      unit: z.enum(["kg", "g", "L", "mL", "pcs", "pack", "box", "sack"]).nullable(),
      at: z.string(),
    }),
  ),
  serviceChargePct: z.number(),
  paid: z.object({
    count: z.number(),
    cash: z.number(),
    gcash: z.number(),
    maya: z.number(),
    qrph: z.number(),
    card: z.number(),
    refunds: z.number(),
  }),
});
export type Overview = z.infer<typeof overviewSchema>;

export const posMenuQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "menu", branchId],
    queryFn: async () => menuSchema.parse(await call("pos_menu", { _branch_id: branchId })),
    refetchInterval: live,
  });

export const ordersQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "orders", branchId],
    queryFn: async () =>
      orderListSchema.parse(await call("pos_order_list", { _branch_id: branchId })),
    refetchInterval: live,
  });

export const orderQuery = (id: string) =>
  queryOptions({
    queryKey: [...root, "order", id],
    queryFn: async () => orderSchema.parse(await call("get_pos_order", { _id: id })),
    refetchInterval: live,
  });

export interface Cardholder {
  name: string;
  idNumber: string;
  kind: "senior" | "pwd";
  lineIds: string[];
}
const cards = (holders: readonly Cardholder[]) =>
  holders.map((holder) => ({
    name: holder.name,
    id_number: holder.idNumber,
    kind: holder.kind,
    line_ids: holder.lineIds,
  }));

/** `lineIds` makes a new total whenever another device adds or cancels a dish. */
export const quoteQuery = (
  id: string,
  lineIds: readonly string[],
  holders: readonly Cardholder[],
) =>
  queryOptions({
    queryKey: [...root, "quote", id, lineIds, holders],
    staleTime: 0,
    queryFn: async () =>
      quoteSchema.parse(
        await call("quote_pos_order", { _order_id: id, _cardholders: cards(holders) }),
      ),
  });

export const overviewQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "overview", branchId],
    queryFn: async () =>
      overviewSchema.parse(await call("pos_manager_overview", { _branch_id: branchId })),
    refetchInterval: live,
  });

export const saveOrder = (input: {
  id: string;
  branchId: string;
  orderType: OrderType;
  tableNo: string;
  add: { id: string; sizeId: string }[];
  remove: string[];
}) =>
  call("save_pos_order", {
    _id: input.id,
    _branch_id: input.branchId,
    _order_type: input.orderType,
    _table_no: input.tableNo,
    _lines: input.add.map((line) => ({ id: line.id, size_id: line.sizeId })),
    _remove: input.remove,
  });

export const sendOrder = async (id: string) =>
  z
    .object({ sent: z.number(), warnings: z.number() })
    .parse(await call("send_pos_order", { _order_id: id }));

export interface PaymentPart {
  method: Method;
  amount: number;
  /** Cash handed over; only for cash. */
  received: number | null;
  /** Reference or approval number; for everything but cash. */
  reference: string | null;
}

export const payOrder = async (input: {
  id: string;
  parts: PaymentPart[];
  cardholders: Cardholder[];
  expectedTotal: number;
}) =>
  z.object({ reference: z.string(), total: z.number(), change: z.number() }).parse(
    await call("pay_pos_order_parts", {
      _order_id: input.id,
      _parts: input.parts.map((part) => ({ ...part })),
      _cardholders: cards(input.cardholders),
      _expected_total: input.expectedTotal,
    }),
  );

export const splitOrder = (input: { id: string; newId: string; lineIds: string[] }) =>
  call("split_pos_order", { _order_id: input.id, _new_id: input.newId, _line_ids: input.lineIds });

export const setDiscount = (input: { id: string; pct: number; reason: string }) =>
  call("set_pos_discount", { _order_id: input.id, _pct: input.pct, _reason: input.reason });

export const setServiceCharge = (input: { branchId: string; pct: number }) =>
  call("set_pos_service_charge", { _branch_id: input.branchId, _pct: input.pct });

export const requestCancel = (input: {
  id: string;
  orderId: string;
  lineIds: string[];
  reason: string;
}) =>
  call("request_pos_cancel", {
    _id: input.id,
    _order_id: input.orderId,
    _line_ids: input.lineIds,
    _reason: input.reason,
  });

export const reviewCancel = (input: {
  id: string;
  approve: boolean;
  prepared: boolean | null;
  note: string;
}) =>
  call("review_pos_cancel", {
    _id: input.id,
    _approve: input.approve,
    _prepared: input.prepared,
    _note: input.note,
  });

export const checkWarning = (id: number) => call("check_pos_warning", { _id: id });
