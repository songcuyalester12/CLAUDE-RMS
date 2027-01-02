import { ownWayRows } from "@/features/pos/payments";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { toCsv } from "@/features/pos/csv";
import { call } from "@/lib/database";

const amount = z.coerce.number();

const salesSchema = z.object({
  orders: z.number(),
  sales: amount,
  discount: amount,
  serviceCharge: amount,
  refunds: amount,
  cancelled: z.number(),
  cash: amount,
  gcash: amount,
  maya: amount,
  qrph: amount,
  card: amount,
  custom1: amount.optional(),
  custom2: amount.optional(),
  custom3: amount.optional(),
  custom4: amount.optional(),
  custom5: amount.optional(),
  days: z.array(z.object({ date: z.string(), orders: z.number(), sales: amount })),
  items: z.array(z.object({ name: z.string(), quantity: z.number(), amount })),
  cashiers: z.array(z.object({ name: z.string().nullable(), orders: z.number(), sales: amount })),
});
export type SalesReport = z.infer<typeof salesSchema>;

export const salesQuery = (branchId: string, from: string, to: string) =>
  queryOptions({
    queryKey: ["reports", "sales", branchId, from, to],
    queryFn: async () =>
      salesSchema.parse(
        await call("pos_sales_report", { _branch_id: branchId, _from: from, _to: to }),
      ),
    refetchInterval: 60_000,
  });

export const average = (report: SalesReport) =>
  report.orders > 0 ? Math.round((report.sales / report.orders) * 100) / 100 : 0;

/** The money lines, in the order they are shown and downloaded. */
export function moneyLines(report: SalesReport): [string, number][] {
  return [
    ["Cash", report.cash],
    ["GCash", report.gcash],
    ["Maya", report.maya],
    ["QR Ph", report.qrph],
    ["Card", report.card],
    ...ownWayRows(report),
    ["Discounts given", report.discount],
    ["Service charge", report.serviceCharge],
    ["Refunds", report.refunds],
  ];
}

export function salesCsv(report: SalesReport, from: string, to: string): string {
  return toCsv([
    ["From", from],
    ["To", to],
    ["Total sales", report.sales],
    ["Paid orders", String(report.orders)],
    ["Average per order", average(report)],
    ["Cancellations", String(report.cancelled)],
    ...moneyLines(report),
    [],
    ["Day", "Orders", "Sales"],
    ...report.days.map((day) => [day.date, String(day.orders), day.sales]),
    [],
    ["Item", "Sold", "Amount"],
    ...report.items.map((item) => [item.name, String(item.quantity), item.amount]),
    [],
    ["Cashier", "Orders", "Sales"],
    ...report.cashiers.map((row) => [row.name ?? "", String(row.orders), row.sales]),
  ]);
}
