/** What each printout says. */
import type { KitchenLine } from "@/features/kitchen/tickets";
import { formatDateTime } from "@/lib/dates";
import type { Row } from "./escpos";

export interface Header {
  name: string;
  /** Address, TIN and the like, one per line. */
  details: string;
  cashier: string;
}

export interface SlipLine {
  name: string;
  quantity: number;
  /** For all the servings together. */
  amount: number;
  note: string | null;
}

export interface Bill {
  reference: string;
  place: string;
  lines: readonly SlipLine[];
  discount: number;
  vat: number;
  service: number;
  total: number;
  at: Date;
}

export interface Receipt extends Bill {
  payments: readonly { label: string; amount: number; reference: string | null }[];
  received: number | null;
  change: number | null;
}

const money = (value: number) =>
  value.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const notOfficial: Row = { text: "This is not an official receipt.", center: true, bold: true };

function body(title: string, header: Header, bill: Bill): Row[] {
  const rows: Row[] = [{ text: header.name, center: true, bold: true }];
  if (header.details.trim()) rows.push({ text: header.details, center: true });
  rows.push(
    { text: title, center: true, bold: true },
    { text: `${bill.reference}, ${bill.place}` },
    { text: formatDateTime(bill.at.toISOString()) },
    { text: `Cashier: ${header.cashier}` },
    "rule",
  );
  for (const line of bill.lines) {
    rows.push({ left: `${line.quantity} x ${line.name}`, right: money(line.amount) });
    if (line.note) rows.push({ text: `  ${line.note}` });
  }
  rows.push("rule");
  if (bill.discount > 0) rows.push({ left: "Discount", right: money(bill.discount) });
  if (bill.vat > 0) rows.push({ left: "VAT included", right: money(bill.vat) });
  if (bill.service > 0) rows.push({ left: "Service charge", right: money(bill.service) });
  rows.push({ left: "TOTAL", right: `P${money(bill.total)}`, bold: true });
  return rows;
}

export function billSlip(header: Header, bill: Bill): Row[] {
  return [
    ...body("BILL", header, bill),
    { text: "Senior/PWD discount is applied at payment.", center: true },
    notOfficial,
  ];
}

/** What the customer ordered, printed before it goes to the kitchen or is paid. */
export function orderSlip(header: Header, bill: Bill): Row[] {
  return [
    ...body("ORDER SLIP", header, bill),
    { text: "Discounts are applied at payment.", center: true },
    notOfficial,
  ];
}

export function receiptSlip(header: Header, receipt: Receipt): Row[] {
  const rows = body("RECEIPT", header, receipt);
  for (const payment of receipt.payments) {
    const label = payment.reference ? `${payment.label} ${payment.reference}` : payment.label;
    rows.push({ left: label, right: money(payment.amount) });
  }
  if (receipt.received !== null) {
    rows.push({ left: "Cash given", right: money(receipt.received) });
  }
  if (receipt.change !== null) rows.push({ left: "Change", right: money(receipt.change) });
  rows.push({ text: "Thank you!", center: true }, notOfficial);
  return rows;
}

export type KitchenSlipLine = Pick<KitchenLine, "name" | "note" | "forDish" | "parts">;

function dishes(lines: readonly KitchenSlipLine[]): Row[] {
  const groups = new Map<string, { line: KitchenSlipLine; count: number }>();
  for (const line of lines) {
    const key = JSON.stringify([line.name, line.note, line.forDish, line.parts]);
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { line, count: 1 });
  }
  return [...groups.values()].flatMap(({ line, count }) => {
    const rows: Row[] = [{ text: `${count} x ${line.name}`, bold: true, big: true }];
    if (line.forDish) rows.push({ text: `  with ${line.forDish}` });
    for (const part of line.parts) rows.push({ text: `  ${part}` });
    if (line.note) rows.push({ text: `  NOTE: ${line.note}`, bold: true });
    return rows;
  });
}

function kitchen(
  title: string,
  place: string,
  reference: string,
  lines: readonly KitchenSlipLine[],
  at: Date,
  note?: string | null,
): Row[] {
  return [
    { text: title, center: true, bold: true },
    { text: place, center: true, bold: true, big: true },
    { text: `${reference}, ${formatDateTime(at.toISOString())}` },
    ...(note ? [{ text: `Note: ${note}`, bold: true }] : []),
    "rule",
    ...dishes(lines),
  ];
}

export const kitchenSlip = (
  place: string,
  reference: string,
  lines: readonly KitchenSlipLine[],
  at: Date,
  note?: string | null,
) => kitchen("KITCHEN", place, reference, lines, at, note);

export const cancelSlip = (
  place: string,
  reference: string,
  lines: readonly KitchenSlipLine[],
  at: Date,
) => kitchen("*** CANCELLED, DO NOT MAKE ***", place, reference, lines, at);
