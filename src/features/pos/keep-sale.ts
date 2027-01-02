/** Keeps a sale taken without internet, and prints the kitchen's paper where the counter does that. */
import { toast } from "sonner";

import { print, type PrinterSettings } from "@/features/printing/printer";
import { kitchenSlip } from "@/features/printing/slips";
import { buildSale, toOrder } from "./offline-sale";
import { addSale, type Sale } from "./outbox";
import { orderPlace } from "./pos-service";
import { receiptOf } from "./receipt";
import { kitchenLine } from "./slip-lines";

export function keepSale(
  input: Parameters<typeof buildSale>[0],
  printer: { connected: boolean; settings: PrinterSettings },
  cashier: { name: string; cashier: string },
): Sale {
  const sale = addSale(buildSale(input));
  if (printer.connected && printer.settings.kitchenOnSend) {
    const lines = toOrder(sale).lines;
    void print(
      kitchenSlip(
        orderPlace(sale),
        sale.ref,
        lines.map((line) => kitchenLine(line, lines)),
        new Date(),
        sale.note,
      ),
    ).catch((error: Error) => toast.error(error.message));
  }
  if (printer.connected && printer.settings.receiptOnPay) {
    const header = { ...cashier, details: printer.settings.details };
    void print(receiptOf(toOrder(sale), header)).catch((error: Error) =>
      toast.error(error.message),
    );
  }
  return sale;
}
