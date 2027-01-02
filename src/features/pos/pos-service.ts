/** Orders, payment and the manager's checks. Every rule is enforced by the database. */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import type { CategorySetting } from "./category-layout";
import { tableLabel } from "./table-label";
import { call, refusal } from "@/lib/database";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { Refusal, Sale } from "./outbox";
import { methods, type Method } from "./payments";
import { reportSchema, shiftSchema } from "./report";
import { salesSchema } from "./sales-export";

const root = ["pos"] as const;
/** Other devices change orders too, so the screens ask again on their own. */
const live = 15_000;

const menuSchema = z.array(
  z.object({
    sizeId: z.string(),
    itemId: z.string(),
    name: z.string(),
    sizeName: z.string(),
    // Defaults keep the screen working until the database is updated.
    imagePath: z.string().nullable().default(null),
    category: z.string(),
    price: z.number(),
    regularPrice: z.number().nullable(),
    dineIn: z.boolean(),
    takeout: z.boolean(),
    kind: z.enum(["dish", "add_on", "combo"]),
    soldOut: z.boolean(),
    // Servings the stock can still make. Null when there is nothing to count.
    left: z.number().nullable(),
    leftTakeout: z.number().nullable(),
    // Defaults keep the screen working until the database is updated.
    options: z
      .array(
        z.object({
          label: z.string(),
          options: z.array(
            z.object({ id: z.string(), name: z.string(), extra: z.number(), soldOut: z.boolean() }),
          ),
        }),
      )
      .default([]),
    choices: z
      .array(
        z.object({
          id: z.string(),
          label: z.string(),
          picks: z.number(),
          perPick: z.number(),
          options: z.array(
            z.object({ sizeId: z.string(), name: z.string(), soldOut: z.boolean() }),
          ),
        }),
      )
      .default([]),
  }),
);
export type SellableSize = z.infer<typeof menuSchema>[number];

export function dishName(dish: SellableSize): string {
  return dish.sizeName === "Regular" ? dish.name : `${dish.name} (${dish.sizeName})`;
}

const orderTypeSchema = z.enum(["dine_in", "takeout", "delivery"]);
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
  customerName: z.string().nullable(),
  customerPhone: z.string().nullable(),
  deliveryAddress: z.string().nullable(),
  rider: z.string().nullable(),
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
      inKitchen: z.boolean().default(true),
      note: z.string().nullable(),
      parentId: z.string().nullable(),
      choices: z.array(z.string()).default([]),
      options: z.array(z.string()).default([]),
      picks: z.array(z.object({ choice_id: z.string(), size_id: z.string() })).default([]),
      parts: z.array(z.string()).default([]),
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
    customerName: z.string().nullable(),
    status: statusSchema,
    count: z.number(),
    unsent: z.number(),
    ready: z.number(),
    paidAt: z.string().nullable(),
    refund: z.number(),
    // Defaults keep the list working before the database update is run.
    cancelWaiting: z.boolean().default(false),
    cancelReason: z.string().nullable().default(null),
  }),
);
export type OrderSummary = z.infer<typeof orderListSchema>[number];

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
      kind: z.enum(["shortage", "no_recipe", "inactive", "not_returned", "offline_price"]),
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

export const categoryLayoutQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "categories", branchId],
    queryFn: async () =>
      z
        .array(z.object({ name: z.string(), hidden: z.boolean() }))
        .parse(await call("pos_category_layout", { _branch_id: branchId })),
    refetchInterval: live,
    // The POS still works before the database update is run.
    retry: false,
  });

export const setCategoryLayout = (input: { branchId: string; layout: CategorySetting[] }) =>
  call("set_pos_category_layout", {
    _branch_id: input.branchId,
    _categories: input.layout.map((entry) => ({ name: entry.name, hidden: entry.hidden })),
  });

export const ordersQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "orders", branchId],
    queryFn: async () =>
      orderListSchema.parse(await call("pos_order_list", { _branch_id: branchId })),
    refetchInterval: live,
  });

export const readOrder = async (id: string) =>
  orderSchema.parse(await call("get_pos_order", { _id: id }));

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

/** The price of an unpaid order as it stands, without senior or PWD cards. */
export const quoteOrder = async (id: string) =>
  quoteSchema.parse(await call("quote_pos_order", { _order_id: id, _cardholders: [] }));

export const overviewQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "overview", branchId],
    queryFn: async () =>
      overviewSchema.parse(await call("pos_manager_overview", { _branch_id: branchId })),
    refetchInterval: live,
  });

/** One flavor chosen for a bundle. */
export type Pick = { choice_id: string; size_id: string };

export const saveOrder = (input: {
  id: string;
  branchId: string;
  orderType: OrderType;
  tableNo: string;
  add: {
    id: string;
    sizeId: string;
    note?: string | null;
    parentId?: string | null;
    picks?: Pick[] | undefined;
    options?: string[] | undefined;
  }[];
  remove: string[];
}) =>
  call("save_pos_order", {
    _id: input.id,
    _branch_id: input.branchId,
    _order_type: input.orderType,
    _table_no: input.tableNo,
    _lines: input.add.map((line) => ({
      id: line.id,
      size_id: line.sizeId,
      note: line.note ?? null,
      parent_id: line.parentId ?? null,
      choices: line.picks ?? [],
      options: line.options ?? [],
    })),
    _remove: input.remove,
  });

/** The cashier's note on the whole order. */
export const noteQuery = (id: string) =>
  queryOptions({
    queryKey: ["pos", "note", id],
    queryFn: async () =>
      z
        .string()
        .nullable()
        .parse(await call("pos_order_note", { _id: id })),
    refetchInterval: live,
    // The order screen still works before the database update is run.
    retry: false,
  });

export const setOrderNote = (input: { id: string; note: string }) =>
  call("set_pos_order_note", { _id: input.id, _note: input.note });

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

const setupSchema = z.object({ tableCount: z.number(), qrToken: z.string().nullable() });
export const setupQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "setup", branchId],
    queryFn: async () => setupSchema.parse(await call("pos_setup", { _branch_id: branchId })),
    refetchInterval: live,
  });

/** Kept on the tablet so that a total can be worked out without internet. */
export const offlineSetupQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "offlineSetup", branchId],
    queryFn: async () =>
      z
        .object({
          vatRegistered: z.boolean(),
          vatRate: z.number(),
          servicePct: z.number(),
          bundles: z.record(z.string(), z.array(z.string())),
        })
        .parse(await call("pos_offline_setup", { _branch_id: branchId })),
    refetchInterval: 60_000,
    // The POS still works before the database update is run.
    retry: false,
  });

export async function uploadSale(sale: Sale): Promise<Refusal> {
  const { error } = await supabase.rpc("upload_offline_sale", {
    _sale: sale as unknown as Json,
  });
  if (!error) return null;
  // No code means the database was never reached; an expired sign-in is renewed and tried again.
  const offline = !error.code || error.code === "PGRST301" || error.code === "PGRST303";
  return { message: refusal(error.message).message, offline };
}

const requestsSchema = z.array(
  z.object({ id: z.string(), tableNo: z.string(), at: z.string(), items: z.array(z.string()) }),
);
export const requestsQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "requests", branchId],
    queryFn: async () =>
      requestsSchema.parse(await call("pos_requests_list", { _branch_id: branchId })),
    refetchInterval: live,
  });

export const acceptRequest = async (id: string) =>
  z.string().parse(await call("accept_pos_request", { _id: id }));
export const rejectRequest = (id: string) => call("reject_pos_request", { _id: id });

/** Free items that customers chose on their loyalty card. */
const claimsSchema = z.array(
  z.object({
    id: z.string(),
    member: z.string(),
    item: z.string(),
    at: z.string(),
    sizeId: z.string().default(""),
  }),
);
export type Claim = z.infer<typeof claimsSchema>[number];
export const claimsQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "claims", branchId],
    queryFn: async () =>
      claimsSchema.parse(await call("loyalty_claims_list", { _branch_id: branchId })),
    refetchInterval: live,
    retry: false,
  });
export const acceptClaim = (input: {
  id: string;
  orderId: string;
  orderType: OrderType;
  tableNo: string | null;
  options: string[];
}) =>
  call("loyalty_claim_accept", {
    _id: input.id,
    _order_id: input.orderId,
    _order_type: input.orderType,
    _table_no: input.tableNo ?? "",
    // Left out when there is nothing to pick, so this also works before the database is updated.
    ...(input.options.length > 0 && { _options: input.options }),
  });
export const rejectClaim = (id: string) => call("loyalty_claim_reject", { _id: id });

export const mergeOrders = (input: { from: string; into: string }) =>
  call("merge_pos_orders", { _from: input.from, _into: input.into });

export const setSoldOut = (input: { branchId: string; sizeId: string; soldOut: boolean }) =>
  call("set_pos_sold_out", {
    _branch_id: input.branchId,
    _size_id: input.sizeId,
    _sold_out: input.soldOut,
  });

const booking = z.object({
  id: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  guests: z.number(),
  at: z.string(),
  note: z.string().nullable(),
});
const floorSchema = z.object({
  tables: z.array(
    z.object({
      // Null for a table typed by hand on an order, which is not in the list.
      id: z.string().nullable(),
      name: z.string(),
      seated: z.boolean(),
      booking: booking.extend({ held: z.boolean() }).nullable(),
    }),
  ),
  upcoming: z.array(booking.extend({ tableName: z.string() })),
});
export type Floor = z.infer<typeof floorSchema>;

export const floorQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "floor", branchId],
    queryFn: async () => floorSchema.parse(await call("pos_floor", { _branch_id: branchId })),
    refetchInterval: live,
  });

export const addTable = (input: { branchId: string; id: string; name: string }) =>
  call("add_pos_table", { _branch_id: input.branchId, _id: input.id, _name: input.name });
export const renameTable = (input: { id: string; name: string }) =>
  call("rename_pos_table", { _id: input.id, _name: input.name });
export const removeTable = (id: string) => call("remove_pos_table", { _id: id });
export const bookTable = (input: {
  id: string;
  tableId: string;
  name: string;
  phone: string;
  guests: number;
  at: string;
  note: string;
}) =>
  call("book_pos_table", {
    _id: input.id,
    _table_id: input.tableId,
    _name: input.name,
    _phone: input.phone,
    _guests: input.guests,
    _at: input.at,
    _note: input.note,
  });
export const cancelBooking = (id: string) => call("cancel_pos_booking", { _id: id });
export const seatBooking = (id: string) => call("seat_pos_booking", { _id: id });
export const customerLeft = (input: { branchId: string; table: string }) =>
  call("pos_customer_left", { _branch_id: input.branchId, _table: input.table });

export const setQr = (input: { branchId: string; on: boolean }) =>
  call("set_pos_qr", { _branch_id: input.branchId, _on: input.on });

export interface Delivery {
  name: string;
  phone: string;
  address: string;
  rider: string;
}
export const setDelivery = (input: Delivery & { id: string }) =>
  call("set_pos_delivery", {
    _order_id: input.id,
    _name: input.name,
    _phone: input.phone,
    _address: input.address,
    _rider: input.rider,
  });

/** "Table 4", "Takeout" or "Delivery: Ana", for lists and headings. */
export function orderPlace(order: {
  orderType: OrderType;
  tableNo: string | null;
  customerName?: string | null;
}): string {
  if (order.orderType === "dine_in") return tableLabel(order.tableNo);
  if (order.orderType === "takeout") return "Takeout";
  return order.customerName ? `Delivery: ${order.customerName}` : "Delivery";
}

export const shiftQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "shift", branchId],
    queryFn: async () =>
      shiftSchema.nullable().parse(await call("get_pos_shift", { _branch_id: branchId })),
    refetchInterval: live,
  });

export const reportQuery = (branchId: string, date: string) =>
  queryOptions({
    queryKey: [...root, "report", branchId, date],
    queryFn: async () =>
      reportSchema.parse(await call("pos_daily_report", { _branch_id: branchId, _date: date })),
    refetchInterval: live,
  });

const payMethod = z.enum(methods);
const dayCheckSchema = z.object({
  lines: z.array(
    z.object({
      method: payMethod,
      expected: z.number(),
      actual: z.number().nullable(),
      reason: z.string().nullable(),
    }),
  ),
  checkedBy: z.string().nullable(),
  checkedAt: z.string().nullable(),
  changed: z.boolean(),
  history: z.array(
    z.object({
      date: z.string(),
      difference: z.number(),
      by: z.string(),
      reasons: z.array(z.string()),
      changed: z.boolean(),
    }),
  ),
});
export type DayCheck = z.infer<typeof dayCheckSchema>;
export const dayCheckQuery = (branchId: string, date: string) =>
  queryOptions({
    queryKey: [...root, "day-check", branchId, date],
    queryFn: async () =>
      dayCheckSchema.parse(await call("pos_day_check", { _branch_id: branchId, _date: date })),
    refetchInterval: live,
    retry: false,
  });
export const saveDayCheck = (input: {
  branchId: string;
  date: string;
  lines: { method: string; expected: number; actual: number; reason: string | null }[];
}) =>
  call("save_pos_day_check", {
    _branch_id: input.branchId,
    _date: input.date,
    _lines: input.lines,
  });

export const openShift = (input: { id: string; branchId: string; opening: number }) =>
  call("open_pos_shift", { _id: input.id, _branch_id: input.branchId, _opening: input.opening });

export const addCashOut = (input: {
  id: string;
  shiftId: string;
  amount: number;
  reason: string;
  category: string;
}) =>
  call("add_pos_cash_out", {
    _id: input.id,
    _shift_id: input.shiftId,
    _amount: input.amount,
    _reason: input.reason,
    _category: input.category,
  });

export const closeShift = (input: {
  id: string;
  counted: number;
  seenExpected: number;
  note: string;
}) =>
  call("close_pos_shift", {
    _id: input.id,
    _counted: input.counted,
    _seen_expected: input.seenExpected,
    _note: input.note,
  });

export const readSales = async (input: { branchId: string; from: string; to: string }) =>
  salesSchema.parse(
    await call("pos_export", { _branch_id: input.branchId, _from: input.from, _to: input.to }),
  );
