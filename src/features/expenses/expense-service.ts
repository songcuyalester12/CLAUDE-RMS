import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { toCsv } from "@/features/pos/csv";
import { call } from "@/lib/database";
import { formatDateTime } from "@/lib/dates";
import { uploadDocument } from "@/lib/documents";

export const categories = [
  { value: "rent", label: "Rent" },
  { value: "electricity", label: "Electricity" },
  { value: "water", label: "Water" },
  { value: "internet", label: "Internet" },
  { value: "gas", label: "Gas (LPG)" },
  { value: "salaries", label: "Salaries" },
  { value: "repairs", label: "Repairs" },
  { value: "supplies", label: "Supplies" },
  { value: "other", label: "Other" },
] as const;
export type Category = (typeof categories)[number]["value"];

export const methods = [
  { value: "cash", label: "Cash" },
  { value: "gcash", label: "GCash" },
  { value: "bank", label: "Bank" },
  { value: "card", label: "Card" },
] as const;
export type Method = (typeof methods)[number]["value"];

export const categoryName = (value: string) =>
  categories.find((entry) => entry.value === value)?.label ?? value;
export const methodName = (value: string) =>
  methods.find((entry) => entry.value === value)?.label ?? value;

const amount = z.coerce.number();
const listSchema = z.object({
  expenses: z.array(
    z.object({
      id: z.string(),
      spentOn: z.string(),
      category: z.string(),
      amount,
      method: z.string(),
      note: z.string(),
      receiptPath: z.string().nullable(),
      by: z.string().nullable(),
      /** Why it was cancelled; null while it counts. */
      cancelled: z.string().nullable(),
    }),
  ),
  drawer: z.array(
    z.object({
      id: z.string(),
      at: z.string(),
      amount,
      reason: z.string(),
      category: z.string().default("other"),
      by: z.string().nullable(),
    }),
  ),
});
export type ExpenseList = z.infer<typeof listSchema>;

const root = ["expenses"] as const;
export const expensesQuery = (branchId: string, from: string, to: string) =>
  queryOptions({
    queryKey: [...root, branchId, from, to],
    queryFn: async () =>
      listSchema.parse(await call("list_expenses", { _branch_id: branchId, _from: from, _to: to })),
  });

export async function saveExpense(input: {
  id: string;
  branchId: string;
  spentOn: string;
  category: Category;
  amount: number;
  method: Method;
  note: string;
  receipt: File | null;
}) {
  const path = input.receipt ? await uploadDocument(input.branchId, input.receipt) : null;
  await call("save_expense", {
    _id: input.id,
    _branch_id: input.branchId,
    _spent_on: input.spentOn,
    _category: input.category,
    _amount: input.amount,
    _method: input.method,
    _note: input.note,
    _receipt_path: path,
  });
}

export async function cancelExpense(input: { id: string; reason: string }) {
  await call("cancel_expense", { _id: input.id, _reason: input.reason });
}

/** What was spent, by type, largest first. Drawer cash is its own line. */
export function totals(list: ExpenseList): { total: number; byType: [string, number][] } {
  const sums = new Map<string, number>();
  const add = (name: string, value: number) =>
    sums.set(name, Math.round(((sums.get(name) ?? 0) + value) * 100) / 100);
  for (const row of list.expenses) {
    if (!row.cancelled) add(categoryName(row.category), row.amount);
  }
  for (const row of list.drawer) add("Cash from drawer", row.amount);
  const byType = [...sums].sort((a, b) => b[1] - a[1]);
  const total = Math.round(byType.reduce((sum, [, value]) => sum + value, 0) * 100) / 100;
  return { total, byType };
}

export function expensesCsv(list: ExpenseList, from: string, to: string): string {
  const { total } = totals(list);
  return toCsv([
    ["From", from],
    ["To", to],
    ["Total spent", total],
    [],
    ["Date", "Type", "Amount", "Paid by", "Note", "Entered by", "Cancelled because"],
    ...list.expenses.map((row) => [
      row.spentOn,
      categoryName(row.category),
      row.amount,
      methodName(row.method),
      row.note,
      row.by ?? "",
      row.cancelled ?? "",
    ]),
    ...list.drawer.map((row) => [
      formatDateTime(row.at),
      `${categoryName(row.category)} (from drawer)`,
      row.amount,
      "Cash",
      row.reason,
      row.by ?? "",
      "",
    ]),
  ]);
}
