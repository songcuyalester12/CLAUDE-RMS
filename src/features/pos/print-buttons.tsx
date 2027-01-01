import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { print, usePrinter } from "@/features/printing/printer";
import { billSlip, kitchenSlip, receiptSlip, type Header } from "@/features/printing/slips";
import { OrderSlip } from "./order-slip";
import { methodName } from "./payments";
import { orderPlace, quoteOrder, type Order } from "./pos-service";
import { slipLines } from "./slip-lines";

/** One tap to the Bluetooth printer. Without one, the browser's own print stays. */
export function PrintButtons({
  order,
  unsaved,
  save,
  canPrice,
}: {
  order: Order;
  /** Dishes on the screen that the database does not have yet. */
  unsaved: boolean;
  save: () => Promise<void>;
  canPrice: boolean;
}) {
  const { access } = useAccess();
  const { connected, settings } = usePrinter();
  const [busy, setBusy] = useState(false);
  const lines = order.lines.filter((line) => !line.cancelled);
  if (!connected) return <OrderSlip order={order} />;
  if (lines.length === 0) return null;

  const header: Header = {
    name: access.branches[0]?.restaurantName ?? "",
    details: settings.details,
    cashier: access.fullName,
  };
  const bill = { reference: order.reference, place: orderPlace(order) };

  function run(action: () => Promise<void>) {
    setBusy(true);
    void action()
      .catch((error: Error) => toast.error(error.message))
      .finally(() => setBusy(false));
  }

  async function printBill() {
    if (unsaved) await save();
    // The price comes from the database, so the paper matches what payment will ask.
    const quote = await quoteOrder(order.id);
    await print(
      billSlip(header, {
        ...bill,
        lines: slipLines(order.lines, new Map(quote.lines.map((line) => [line.id, line.amount]))),
        discount: quote.discount,
        vat: quote.vat,
        service: quote.service,
        total: quote.total,
        at: new Date(),
      }),
    );
  }

  async function printReceipt() {
    const cash = order.payments
      .filter((payment) => payment.method === "cash")
      .reduce((sum, payment) => sum + payment.amount, 0);
    await print(
      receiptSlip(header, {
        ...bill,
        lines: slipLines(order.lines),
        discount: order.discount ?? 0,
        vat: order.vat ?? 0,
        service: order.serviceCharge,
        total: order.total ?? 0,
        at: new Date(order.paidAt ?? Date.now()),
        payments: order.payments.map((payment) => ({
          label: methodName[payment.method],
          amount: payment.amount,
          reference: payment.reference,
        })),
        received: order.received,
        change: order.received === null ? null : order.received - cash,
      }),
    );
  }

  const sent = lines.filter((line) => line.sent);
  return (
    <div className="grid gap-2">
      {order.status === "paid" ? (
        <Button className="h-11" disabled={busy} onClick={() => run(printReceipt)}>
          Print receipt
        </Button>
      ) : (
        canPrice && (
          <Button
            variant="outline"
            className="h-11 bg-card"
            disabled={busy}
            onClick={() => run(printBill)}
          >
            Print bill
          </Button>
        )
      )}
      {sent.length > 0 && (
        <Button
          variant="outline"
          className="h-11 bg-card"
          disabled={busy}
          onClick={() =>
            run(() =>
              print(
                kitchenSlip(
                  bill.place,
                  order.reference,
                  sent.map((line) => ({
                    name: line.name,
                    note: line.note,
                    forDish: lines.find((other) => other.id === line.parentId)?.name ?? null,
                    parts: [],
                  })),
                  new Date(),
                ),
              ),
            )
          }
        >
          Print kitchen slip
        </Button>
      )}
    </div>
  );
}
