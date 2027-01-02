/** Counting Philippine bills and coins. Sums are done in centavos so none get lost. */
import type { Row } from "@/features/printing/escpos";
import { formatDateTime } from "@/lib/dates";

export const denominations = [1000, 500, 200, 100, 50, 20, 10, 5, 1, 0.25] as const;

/** What was typed, by denomination. */
export type Counts = Partial<Record<string, string>>;

export const denominationName = (value: number) => (value < 1 ? "25 sentimo" : String(value));

export function countRows(counts: Counts) {
  return denominations.flatMap((value) => {
    const count = Number(counts[String(value)] ?? 0);
    return Number.isInteger(count) && count > 0
      ? [{ value, count, amount: (Math.round(value * 100) * count) / 100 }]
      : [];
  });
}

export const countTotal = (counts: Counts) =>
  countRows(counts).reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100;

const number = new Intl.NumberFormat("en-PH", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export interface CountSlip {
  restaurant: string;
  title: string;
  by: string;
  at: Date;
  counts: Counts;
  /** What the system says should be there. */
  expected: number;
}

export function countSlip(slip: CountSlip): Row[] {
  const total = countTotal(slip.counts);
  const gap = Math.round((total - slip.expected) * 100) / 100;
  return [
    { text: slip.restaurant, center: true, bold: true },
    { text: "MONEY COUNT", center: true, bold: true },
    { text: slip.title },
    { text: formatDateTime(slip.at.toISOString()) },
    { text: `Counted by: ${slip.by}` },
    "rule",
    ...countRows(slip.counts).map((row) => ({
      left: `${denominationName(row.value)} x ${row.count}`,
      right: number.format(row.amount),
    })),
    "rule",
    { left: "TOTAL", right: `P${number.format(total)}`, bold: true },
    { left: "System says", right: `P${number.format(slip.expected)}` },
    gap === 0
      ? { left: "Difference", right: "None" }
      : { left: gap < 0 ? "Short" : "Over", right: `P${number.format(Math.abs(gap))}` },
    { text: " " },
    { text: "Signature: ____________" },
  ];
}
