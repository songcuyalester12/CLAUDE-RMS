import { receiptSlip, type Header } from "@/features/printing/slips";
import { methodName } from "./payments";
import { orderPlace, type Order } from "./pos-service";
import { slipLines } from "./slip-lines";

/** The receipt of a paid order. */
export function receiptOf(order: Order, header: Header) {
  const cash = order.payments
    .filter((payment) => payment.method === "cash")
    .reduce((sum, payment) => sum + payment.amount, 0);
  return receiptSlip(header, {
    reference: order.reference,
    place: orderPlace(order),
    lines: slipLines(order.lines),
    discount: order.discount ?? 0,
    vat: order.vat ?? 0,
    service: order.serviceCharge,
    total: order.total ?? 0,
    at: new Date(order.paidAt ?? Date.now()),
    payments: order.payments.map((payment) => ({
      label: methodName(payment.method),
      amount: payment.amount,
      reference: payment.reference,
    })),
    received: order.received,
    change: order.received === null ? null : order.received - cash,
  });
}
