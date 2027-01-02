import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { print, usePrinter } from "@/features/printing/printer";
import { orderSlip, type Header, type SlipLine } from "@/features/printing/slips";
import { pesoExact } from "@/lib/format";

/** Prints what is on the screen. Nothing is saved or sent to the kitchen. */
export function PrintOrderButton({
  reference,
  place,
  lines,
  total,
  header,
  className,
}: {
  reference: string;
  place: string;
  lines: readonly SlipLine[];
  total: number;
  header: Omit<Header, "details">;
  className?: string;
}) {
  const { connected, settings } = usePrinter();
  // Without a Bluetooth printer the browser prints the page, which holds only the slip.
  const [onPage, setOnPage] = useState(false);

  useEffect(() => {
    if (!onPage) return;
    const done = () => setOnPage(false);
    window.addEventListener("afterprint", done);
    window.print();
    return () => window.removeEventListener("afterprint", done);
  }, [onPage]);

  function press() {
    if (!connected) return setOnPage(true);
    void print(
      orderSlip(
        { ...header, details: settings.details },
        { reference, place, lines, total, discount: 0, vat: 0, service: 0, at: new Date() },
      ),
    ).catch((error: Error) => toast.error(error.message));
  }

  return (
    <>
      <Button variant="outline" className={className} disabled={lines.length === 0} onClick={press}>
        Print
      </Button>
      {onPage &&
        createPortal(
          <div className="print-slip">
            <p>
              <strong>{header.name}</strong>
            </p>
            <p>ORDER SLIP</p>
            <p>
              {reference}, {place}
            </p>
            <hr />
            {lines.map((line, index) => (
              <p key={index}>
                {line.quantity} × {line.name} {pesoExact(line.amount)}
                {line.note && ` [${line.note}]`}
              </p>
            ))}
            <hr />
            <p>
              <strong>Total {pesoExact(total)}</strong>
            </p>
            <p>This is not an official receipt.</p>
          </div>,
          document.body,
        )}
    </>
  );
}
