/** A copy of sales to keep outside KaHapsay POS, one file for each kind of record. */
import { z } from "zod";

import { formatDateTime } from "@/lib/dates";
import { toCsv } from "./csv";
import { methodName, methods } from "./payments";
import { shiftSchema, shortOrOver } from "./report";

export const salesSchema = z.object({
  orders: z.array(
    z.object({
      reference: z.string(),
      at: z.string(),
      type: z.string(),
      tableNo: z.string().nullable(),
      status: z.string(),
      total: z.number().nullable(),
      discount: z.number().nullable(),
      vat: z.number().nullable(),
      serviceCharge: z.number(),
      refund: z.number(),
      cashier: z.string().nullable(),
    }),
  ),
  dishes: z.array(
    z.object({
      reference: z.string(),
      at: z.string(),
      dish: z.string(),
      price: z.number(),
      amount: z.number().nullable(),
      discountKind: z.string().nullable(),
      note: z.string().nullable(),
      cancelled: z.boolean(),
    }),
  ),
  payments: z.array(
    z.object({
      reference: z.string(),
      at: z.string(),
      method: z.enum(methods),
      amount: z.number(),
      paymentReference: z.string().nullable(),
    }),
  ),
  shifts: z.array(shiftSchema),
});
export type SalesExport = z.infer<typeof salesSchema>;

export const exportKinds = [
  ["orders", "Orders"],
  ["dishes", "Dishes sold"],
  ["payments", "Payments"],
  ["shifts", "Shifts"],
] as const;
export type ExportKind = (typeof exportKinds)[number][0];

export function exportFile(data: SalesExport, kind: ExportKind): string {
  if (kind === "orders") {
    return toCsv([
      [
        "Order",
        "Time",
        "Type",
        "Table",
        "Status",
        "Total",
        "Discount",
        "VAT",
        "Service charge",
        "Refund",
        "Cashier",
      ],
      ...data.orders.map((o) => [
        o.reference,
        formatDateTime(o.at),
        o.type.replace("_", "-"),
        o.tableNo ?? "",
        o.status,
        o.total ?? "",
        o.discount ?? "",
        o.vat ?? "",
        o.serviceCharge,
        o.refund,
        o.cashier ?? "",
      ]),
    ]);
  }
  if (kind === "dishes") {
    return toCsv([
      ["Order", "Time", "Dish", "Price", "Charged", "Discount", "Note", "Cancelled"],
      ...data.dishes.map((d) => [
        d.reference,
        formatDateTime(d.at),
        d.dish,
        d.price,
        d.amount ?? "",
        d.discountKind === "none" ? "" : (d.discountKind ?? ""),
        d.note ?? "",
        d.cancelled ? "Yes" : "",
      ]),
    ]);
  }
  if (kind === "payments") {
    return toCsv([
      ["Order", "Time", "Method", "Amount", "Reference"],
      ...data.payments.map((p) => [
        p.reference,
        formatDateTime(p.at),
        methodName[p.method],
        p.amount,
        p.paymentReference ?? "",
      ]),
    ]);
  }
  return toCsv([
    [
      "Opened",
      "By",
      "Closed",
      "By",
      "Starting cash",
      "Cash sales",
      "Refunds",
      "Cash out",
      "Should be",
      "Counted",
      "Result",
      "Reason",
    ],
    ...data.shifts.map((s) => [
      formatDateTime(s.openedAt),
      s.openedBy ?? "",
      s.closedAt ? formatDateTime(s.closedAt) : "",
      s.closedBy ?? "",
      s.openingCash,
      s.cashSales,
      s.refunds,
      s.cashOut,
      s.expected,
      s.counted ?? "",
      shortOrOver(s.difference),
      s.note ?? "",
    ]),
  ]);
}
