import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { acceptRequest, rejectRequest, setQr, setTableCount, setupQuery } from "./pos-service";

interface OpenOrder {
  id: string;
  tableNo: string | null;
  count: number;
  unsent: number;
  ready: number;
}

/** Every table, free or taken. */
export function TableMap({
  count,
  orders,
  onOpen,
  onNew,
}: {
  count: number;
  orders: readonly OpenOrder[];
  onOpen: (id: string) => void;
  onNew: (table: string) => void;
}) {
  const numbered = Array.from({ length: count }, (_, i) => String(i + 1));
  // A table typed as "Patio" is still shown while it has an order.
  const others = orders
    .map((order) => order.tableNo)
    .filter((table): table is string => table !== null && !numbered.includes(table));
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
      {[...numbered, ...new Set(others)].map((table) => {
        const here = orders.filter((order) => order.tableNo === table);
        const dishes = here.reduce((sum, order) => sum + order.count, 0);
        const ready = here.reduce((sum, order) => sum + order.ready, 0);
        return (
          <li key={table}>
            <button
              type="button"
              className={cn(
                "min-h-24 w-full rounded-lg border-2 bg-card p-2 text-center",
                here.length > 0 && "border-primary bg-primary/10",
              )}
              onClick={() => (here[0] ? onOpen(here[0].id) : onNew(table))}
            >
              <span className="block text-lg font-semibold">Table {table}</span>
              <span className="block text-sm text-muted-foreground">
                {here.length === 0
                  ? "Free"
                  : `${dishes} ${dishes === 1 ? "dish" : "dishes"}${ready ? `, ${ready} ready` : ""}`}
              </span>
              {here.length > 1 && <span className="block text-sm">{here.length} bills</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** What customers sent from their own phones. Nothing reaches the kitchen until staff accept it. */
export function RequestList({
  requests,
  onAccepted,
}: {
  requests: readonly { id: string; tableNo: string; at: string; items: string[] }[];
  onAccepted: (orderId: string) => void;
}) {
  const accept = useRecordAction(acceptRequest);
  const reject = useRecordAction(rejectRequest);
  const failed = (error: Error) => toast.error(error.message);
  if (requests.length === 0) return <p className="text-muted-foreground">Nothing is waiting.</p>;
  return (
    <ul className="space-y-3">
      {requests.map((request) => (
        <li key={request.id} className="rounded-lg border bg-card p-4">
          <h2 className="text-lg font-semibold">Table {request.tableNo}</h2>
          <p className="text-sm text-muted-foreground">{formatDateTime(request.at)}</p>
          <ul className="my-2">
            {request.items.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
          <p className="mb-2 text-sm">
            Check the table before accepting. Then press Send to kitchen.
          </p>
          <div className="flex gap-2">
            <Button
              className="h-11 flex-1"
              disabled={accept.isPending || reject.isPending}
              onClick={() => void accept.mutateAsync(request.id).then(onAccepted).catch(failed)}
            >
              Accept
            </Button>
            <Button
              variant="outline"
              className="h-11"
              disabled={accept.isPending || reject.isPending}
              onClick={() => void reject.mutateAsync(request.id).catch(failed)}
            >
              Reject
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Manager settings for the table map and customer ordering. */
export function FloorSettings({ branchId }: { branchId: string }) {
  const setup = useQuery(setupQuery(branchId));
  const save = useRecordAction(setTableCount);
  const qr = useRecordAction(setQr);
  const [typed, setTyped] = useState<string | null>(null);
  const failed = (error: Error) => toast.error(error.message);
  if (!setup.data) return null;
  const link = setup.data.qrToken ? `${window.location.origin}/order/${setup.data.qrToken}` : null;
  return (
    <>
      <Panel title="Tables" description="How many tables to show on the table map. 0 hides it.">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void save
              .mutateAsync({ branchId, count: Number(typed) })
              .then(() => {
                setTyped(null);
                toast.success("Tables saved.");
              })
              .catch(failed);
          }}
        >
          <FormField
            label="Number of tables"
            type="number"
            min={0}
            max={100}
            step={1}
            required
            value={typed ?? String(setup.data.tableCount)}
            onChange={(event) => setTyped(event.target.value)}
          />
          <Button type="submit" className="h-11" disabled={save.isPending || typed === null}>
            Save
          </Button>
        </form>
      </Panel>
      <Panel
        title="Customer ordering by QR"
        description="Customers order from their phones. Staff must accept each order."
      >
        {link && (
          <div className="mb-3 space-y-2">
            <p className="break-all rounded-md border p-2 text-sm">{link}?table=1</p>
            <p className="text-sm text-muted-foreground">
              Make one QR code per table, changing the number at the end. This works for customers
              only after RRMS is online.
            </p>
          </div>
        )}
        <Button
          variant={link ? "outline" : "default"}
          className="h-11"
          disabled={qr.isPending}
          onClick={() => void qr.mutateAsync({ branchId, on: !link }).catch(failed)}
        >
          {link ? "Turn off customer ordering" : "Turn on customer ordering"}
        </Button>
      </Panel>
    </>
  );
}
