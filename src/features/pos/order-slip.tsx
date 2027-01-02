import { Fragment } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { business } from "@/config/business";
import { formatDateTime } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { methodName } from "./payments";
import { orderPlace, type Order } from "./pos-service";

const applied = {
  promo: "promo price",
  statutory: "senior/PWD price",
  manager: "manager discount",
  none: "",
} as const;

/** A paper copy of the order. Only the slip itself is printed (see styles.css). */
export function OrderSlip({ order, note }: { order: Order; note?: string }) {
  const lines = order.lines.filter((line) => !line.cancelled);
  if (lines.length === 0) return null;
  return (
    <>
      <Button variant="outline" className="h-11 w-full bg-card" onClick={() => window.print()}>
        Print order slip
      </Button>
      {createPortal(
        <div className="print-slip">
          <p>
            <strong>{business.shortName}</strong>
          </p>
          <p>
            {order.reference}, {orderPlace(order)}
          </p>
          {order.orderType === "delivery" && (
            <p>
              {order.customerPhone}, {order.deliveryAddress}
              {order.rider && ` (rider: ${order.rider})`}
            </p>
          )}
          {order.paidAt && <p>{formatDateTime(order.paidAt)}</p>}
          {note && <p>Note: {note}</p>}
          <hr />
          {lines.map((line) => (
            <Fragment key={line.id}>
              <p>
                1 × {line.name} {pesoExact(line.amount ?? line.price)}
                {line.note && ` [${line.note}]`}
                {line.applied && line.applied !== "none" && ` (${applied[line.applied]})`}
              </p>
            </Fragment>
          ))}
          <hr />
          {order.discount !== null && order.discount > 0 && (
            <p>Discount {pesoExact(order.discount)}</p>
          )}
          {order.vat !== null && order.vat > 0 && <p>VAT included {pesoExact(order.vat)}</p>}
          {order.serviceCharge > 0 && <p>Service charge {pesoExact(order.serviceCharge)}</p>}
          <p>
            <strong>
              Total {pesoExact(order.total ?? lines.reduce((sum, line) => sum + line.price, 0))}
            </strong>
          </p>
          {order.payments.map((payment, index) => (
            <p key={index}>
              Paid by {methodName(payment.method)} {pesoExact(payment.amount)}
              {payment.reference && ` (${payment.reference})`}
            </p>
          ))}
          <p>This is not an official receipt.</p>
        </div>,
        document.body,
      )}
    </>
  );
}
