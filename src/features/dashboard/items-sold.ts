/** Adds up the "Items sold" rows for the box and its printed slip. */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import type { Row } from "@/features/printing/escpos";
import { call } from "@/lib/database";

const amount = z.coerce.number();
const schema = z.array(
  z.object({
    branchId: z.string(),
    cashierId: z.string().nullable(),
    cashier: z.string(),
    category: z.string(),
    item: z.string(),
    quantity: amount,
    sales: amount,
  }),
);
export type SoldRow = z.infer<typeof schema>[number];

export const itemsSoldQuery = (from: string, to: string) =>
  queryOptions({
    queryKey: ["pos", "items-sold", from, to],
    queryFn: async () => schema.parse(await call("items_sold", { _from: from, _to: to })),
    retry: false,
    refetchInterval: 60_000,
  });

export interface Line {
  name: string;
  quantity: number;
  sales: number;
}

function add(rows: readonly SoldRow[], by: "category" | "item"): Line[] {
  const found = new Map<string, Line>();
  for (const row of rows) {
    const line = found.get(row[by]) ?? { name: row[by], quantity: 0, sales: 0 };
    found.set(row[by], {
      name: line.name,
      quantity: line.quantity + row.quantity,
      sales: line.sales + row.sales,
    });
  }
  return [...found.values()];
}

export function totalsOf(rows: readonly SoldRow[]) {
  return {
    quantity: rows.reduce((sum, row) => sum + row.quantity, 0),
    sales: rows.reduce((sum, row) => sum + row.sales, 0),
    categories: add(rows, "category").sort(
      (a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name),
    ),
    items: add(rows, "item").sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function soldSlip(input: {
  restaurant: string;
  period: string;
  cashier: string;
  totals: ReturnType<typeof totalsOf>;
}): Row[] {
  const { totals } = input;
  const line = (entry: Line): Row => ({
    left: `${entry.quantity} x ${entry.name}`,
    right: entry.sales.toFixed(2),
  });
  return [
    { text: input.restaurant, center: true, bold: true },
    { text: "ITEMS SOLD", center: true, bold: true },
    { text: input.period, center: true },
    { text: `Cashier: ${input.cashier}`, center: true },
    "rule",
    { text: "BY CATEGORY", bold: true },
    ...totals.categories.map(line),
    "rule",
    { text: "BY ITEM", bold: true },
    ...totals.items.map(line),
    "rule",
    { left: "Total units", right: String(totals.quantity), bold: true },
    { left: "Total sales", right: `₱${totals.sales.toFixed(2)}`, bold: true },
  ];
}
