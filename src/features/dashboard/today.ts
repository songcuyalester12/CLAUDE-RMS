/** Today's figures for the top of the dashboard. */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { methods } from "@/features/pos/payments";

import { call } from "@/lib/database";

const amount = z.coerce.number();
const dayTotals = z.array(z.object({ branchId: z.string(), orders: amount, sales: amount }));
const schema = z.object({
  today: dayTotals,
  lastWeek: dayTotals,
  hours: z.array(z.object({ branchId: z.string(), hour: amount, sales: amount })),
  recent: z.array(
    z.object({
      branchId: z.string(),
      id: z.string(),
      reference: z.string(),
      at: z.string(),
      orderType: z.enum(["dine_in", "takeout", "delivery"]),
      tableNo: z.string().nullable(),
      method: z.string().nullable(),
      count: amount,
      total: amount,
      status: z.enum(["open", "paid", "cancelled", "waiting"]),
    }),
  ),
  openShifts: z.array(z.object({ branchId: z.string() })),
  // Empty until the database update is run.
  methods: z
    .array(
      z.object({
        branchId: z.string(),
        period: z.enum(["today", "month"]),
        method: z.enum(methods),
        amount,
      }),
    )
    .optional(),
});

export const todayQuery = () =>
  queryOptions({
    queryKey: ["pos", "dashboard-today"],
    queryFn: async () => schema.parse(await call("dashboard_today", {})),
    retry: false,
    refetchInterval: 30_000,
  });

const hourName = (hour: number) => `${hour % 12 || 12}${hour < 12 ? "AM" : "PM"}`;

/** Every hour from the first sale to the last, so a quiet hour shows as a gap. */
export function hourPoints(rows: readonly { hour: number; sales: number }[]) {
  if (rows.length === 0) return [];
  const first = Math.min(...rows.map((row) => row.hour));
  const last = Math.max(...rows.map((row) => row.hour));
  return Array.from({ length: last - first + 1 }, (_, index) => ({
    label: hourName(first + index),
    sales: rows
      .filter((row) => row.hour === first + index)
      .reduce((sum, row) => sum + row.sales, 0),
  }));
}

/** The three places the money goes. Bank covers Maya, QR Ph and card. */
export const pockets = [
  { title: "Cash", note: "Money in the drawer", methods: ["cash"] },
  { title: "GCash", note: "Paid to GCash", methods: ["gcash"] },
  {
    title: "Bank",
    note: "Maya, QR Ph, card and others",
    methods: ["maya", "qrph", "card", "custom1", "custom2", "custom3", "custom4", "custom5"],
  },
] as const;
