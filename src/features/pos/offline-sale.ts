/** Puts together a sale taken without internet, and shows it the way a paid order looks. */
import type { Serving } from "./group-lines";
import { priceSale, type Tax } from "./offline-price";
import type { Sale, SaleDraft } from "./outbox";
import type { Cardholder, Order } from "./pos-service";

export type OfflineSetup = Tax & { bundles: Record<string, string[]> };

export function buildSale(input: {
  branchId: string;
  orderType: "dine_in" | "takeout";
  tableNo: string;
  note: string;
  lines: readonly Serving[];
  /** The sizes that are bundles. */
  combos: ReadonlySet<string>;
  setup: OfflineSetup;
  holders: readonly Cardholder[];
  method: "cash" | "gcash";
  received: number;
  reference: string;
  at: Date;
}): SaleDraft {
  if (input.orderType === "dine_in" && !input.tableNo.trim()) {
    throw new Error("Choose a table first.");
  }
  const holderOf = (id: string) => input.holders.find((holder) => holder.lineIds.includes(id));
  const priced = priceSale(
    input.lines.map((line) => ({
      id: line.id,
      price: line.price,
      regularPrice: line.regularPrice,
      isCombo: input.combos.has(line.sizeId),
      discounted: holderOf(line.id) !== undefined,
    })),
    input.setup,
    input.orderType,
  );
  const cash = input.method === "cash";
  if (cash && !(input.received >= priced.total)) {
    throw new Error("The cash received is less than the total.");
  }
  if (!cash && input.reference.trim().length < 3) {
    throw new Error("Enter the GCash reference number.");
  }
  return {
    id: crypto.randomUUID(),
    at: input.at.toISOString(),
    branchId: input.branchId,
    orderType: input.orderType,
    tableNo: input.orderType === "dine_in" ? input.tableNo : "",
    note: input.note.trim(),
    lines: input.lines.map((line, index) => {
      const holder = holderOf(line.id);
      const amounts = priced.lines[index]!;
      return {
        id: line.id,
        size_id: line.sizeId,
        name: line.name,
        price: line.price,
        regular_price: line.regularPrice,
        amount: amounts.amount,
        vat: amounts.vat,
        applied: amounts.applied,
        cardholder: holder
          ? { name: holder.name.trim(), id_number: holder.idNumber.trim(), kind: holder.kind }
          : null,
        note: line.note ?? null,
        parent_id: line.parentId ?? null,
        picks: line.picks ?? [],
        options: line.options ?? [],
        choices: line.choices ?? [],
        parts: input.combos.has(line.sizeId)
          ? [...(input.setup.bundles[line.sizeId] ?? []), ...(line.choices ?? [])]
          : [],
      };
    }),
    service: priced.service,
    vat: priced.vat,
    discount: priced.discount,
    total: priced.total,
    method: input.method,
    received: cash ? input.received : null,
    reference: cash ? null : input.reference.trim(),
  };
}

export function toOrder(sale: Sale): Order {
  return {
    id: sale.id,
    reference: sale.ref,
    orderType: sale.orderType,
    tableNo: sale.tableNo || null,
    status: "paid",
    total: sale.total,
    vat: sale.vat,
    discount: sale.discount,
    received: sale.received ?? sale.total,
    method: sale.method,
    customerName: null,
    customerPhone: null,
    deliveryAddress: null,
    rider: null,
    serviceCharge: sale.service,
    managerDiscount: 0,
    managerReason: null,
    payments: [{ method: sale.method, amount: sale.total, reference: sale.reference }],
    paymentReference: sale.reference,
    refund: 0,
    paidAt: sale.at,
    cancelWaiting: false,
    lines: sale.lines.map((line) => ({
      id: line.id,
      sizeId: line.size_id,
      name: line.name,
      price: line.price,
      regularPrice: line.regular_price,
      sent: true,
      cancelled: false,
      ready: true,
      inKitchen: true,
      note: line.note,
      parentId: line.parent_id,
      choices: line.choices,
      picks: line.picks,
      options: line.options ?? [],
      parts: line.parts,
      amount: line.amount,
      applied: line.applied,
    })),
  };
}
