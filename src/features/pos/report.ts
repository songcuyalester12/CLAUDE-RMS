/** The day's figures, and the same figures as a file that opens in Excel. */
import { z } from "zod";

import { formatDateTime } from "@/lib/dates";

export const shiftSchema = z.object({
  id: z.string(),
  openedBy: z.string().nullable(),
  openedAt: z.string(),
  closedBy: z.string().nullable(),
  closedAt: z.string().nullable(),
  openingCash: z.number(),
  cashSales: z.number(),
  refunds: z.number(),
  cashOut: z.number(),
  expected: z.number(),
  counted: z.number().nullable(),
  difference: z.number().nullable(),
  note: z.string().nullable(),
  outs: z.array(
    z.object({ id: z.string(), amount: z.number(), reason: z.string(), at: z.string() }),
  ),
});
export type Shift = z.infer<typeof shiftSchema>;

export const reportSchema = z.object({
  orders: z.number(),
  sales: z.number(),
  discount: z.number(),
  serviceCharge: z.number(),
  cash: z.number(),
  gcash: z.number(),
  maya: z.number(),
  qrph: z.number(),
  card: z.number(),
  refunds: z.number(),
  cashOut: z.number(),
  cancellations: z.array(
    z.object({
      reference: z.string(),
      reason: z.string(),
      refund: z.number(),
      items: z.array(z.string()),
    }),
  ),
  cashOuts: z.array(
    z.object({ amount: z.number(), reason: z.string(), by: z.string().nullable(), at: z.string() }),
  ),
  shifts: z.array(shiftSchema),
});
export type DailyReport = z.infer<typeof reportSchema>;

/** "Short 10.00", "Over 5.00", "Exact", or "Still open". */
export function shortOrOver(difference: number | null): string {
  if (difference === null) return "Still open";
  if (difference === 0) return "Exact";
  return `${difference < 0 ? "Short" : "Over"} ${Math.abs(difference).toFixed(2)}`;
}

export function totals(report: DailyReport): [string, number][] {
  return [
    ["Total sales", report.sales],
    ["Cash", report.cash],
    ["GCash", report.gcash],
    ["Maya", report.maya],
    ["QR Ph", report.qrph],
    ["Card", report.card],
    ["Discounts", report.discount],
    ["Service charge", report.serviceCharge],
    ["Refunds", report.refunds],
    ["Cash taken out", report.cashOut],
  ];
}

function cell(value: string | number): string {
  if (typeof value === "number") return value.toFixed(2);
  // Spreadsheets run text that starts like a formula, and staff type some of this text.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function reportCsv(report: DailyReport, date: string): string {
  const rows: (string | number)[][] = [
    ["Date", date],
    ["Paid orders", String(report.orders)],
    ...totals(report),
    [],
    [
      "Shift opened",
      "By",
      "Closed",
      "By",
      "Starting cash",
      "Should be",
      "Counted",
      "Result",
      "Reason",
    ],
    ...report.shifts.map((shift) => [
      formatDateTime(shift.openedAt),
      shift.openedBy ?? "",
      shift.closedAt ? formatDateTime(shift.closedAt) : "",
      shift.closedBy ?? "",
      shift.openingCash,
      shift.expected,
      shift.counted ?? "",
      shortOrOver(shift.difference),
      shift.note ?? "",
    ]),
    [],
    ["Cash taken out", "Amount", "By", "Time"],
    ...report.cashOuts.map((out) => [out.reason, out.amount, out.by ?? "", formatDateTime(out.at)]),
    [],
    ["Cancelled order", "Dishes", "Reason", "Refund"],
    ...report.cancellations.map((c) => [c.reference, c.items.join("; "), c.reason, c.refund]),
  ];
  return rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
