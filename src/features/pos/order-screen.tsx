import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { EmptyNote } from "@/components/shared/page-intro";
import { FormError, FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { useRecordAction } from "@/lib/database";
import { pesoExact } from "@/lib/format";
import { CancelDialog } from "./cancel-dialog";
import { DiscountDialog } from "./discount-dialog";
import { SplitDialog } from "./split-dialog";
import { groupLines, type Serving } from "./group-lines";
import { MenuPicker } from "./menu-picker";
import { StaleNote } from "./stale-note";
import { OrderSlip } from "./order-slip";
import { PaymentDialog } from "./payment-dialog";
import {
  dishName,
  orderQuery,
  ordersQuery,
  posMenuQuery,
  saveOrder,
  sendOrder,
  type OrderType,
  type SellableSize,
} from "./pos-service";

/** One order: pick dishes, send them to the kitchen, take payment. */
export function OrderScreen({
  id,
  branchId,
  onUnsaved,
  onOpen,
}: {
  id: string;
  branchId: string;
  /** Told whether dishes are on the screen that are not saved yet. */
  onUnsaved: (unsaved: boolean) => void;
  /** Shows another order. */
  onOpen: (id: string) => void;
}) {
  const { can } = useAccess();
  const menu = useQuery(posMenuQuery(branchId));
  const list = useQuery(ordersQuery(branchId));
  // A new order is not in the database until it is first saved.
  const [saved, setSaved] = useState(false);
  const exists = saved || (list.data?.some((entry) => entry.id === id) ?? false);
  const order = useQuery({ ...orderQuery(id), enabled: exists });
  const save = useRecordAction(saveOrder);
  const send = useRecordAction(sendOrder);
  const [added, setAdded] = useState<{ id: string; dish: SellableSize }[]>([]);
  const [type, setType] = useState<OrderType>("dine_in");
  const [table, setTable] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const data = order.data;
  const unsaved = added.length > 0;
  useEffect(() => onUnsaved(unsaved), [unsaved, onUnsaved]);
  const orderType = data?.orderType ?? type;
  const tableNo = table ?? data?.tableNo ?? "";
  const isOpen = !data || data.status === "open";
  const busy = save.isPending || send.isPending;

  const lines: Serving[] = [
    ...(data?.lines ?? []),
    ...added
      .filter((entry) => !data?.lines.some((line) => line.id === entry.id))
      .map((entry) => ({
        id: entry.id,
        sizeId: entry.dish.sizeId,
        name: dishName(entry.dish),
        price: entry.dish.price,
        regularPrice: entry.dish.regularPrice,
        sent: false,
        cancelled: false,
      })),
  ];
  const live = lines.filter((line) => !line.cancelled);
  const unsent = live.filter((line) => !line.sent);
  const subtotal = live.reduce((sum, line) => sum + line.price, 0);

  /** Saves what is on the screen, taking off `remove`. */
  async function store(remove: string[] = []) {
    const add = added
      .filter((entry) => !remove.includes(entry.id))
      .map((entry) => ({ id: entry.id, sizeId: entry.dish.sizeId }));
    await save.mutateAsync({ id, branchId, orderType, tableNo, add, remove });
    setSaved(true);
    setAdded((current) =>
      current.filter(
        (entry) => !add.some((line) => line.id === entry.id) && !remove.includes(entry.id),
      ),
    );
  }

  async function run(action: () => Promise<void>) {
    setProblem(null);
    try {
      await action();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Please try again.");
    }
  }

  function takeOff(lineId: string) {
    // A dish that was never saved only has to leave the screen.
    if (added.some((entry) => entry.id === lineId)) {
      setAdded(added.filter((entry) => entry.id !== lineId));
    } else {
      void run(() => store([lineId]));
    }
  }

  const failed = menu.error ?? order.error;
  if (!menu.data || (exists && !data)) {
    return <EmptyNote>{failed ? "Could not load. Check the connection." : "Loading…"}</EmptyNote>;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_24rem] lg:items-start">
      {isOpen ? (
        <MenuPicker
          dishes={menu.data.filter((dish) =>
            orderType === "dine_in" ? dish.dineIn : dish.takeout,
          )}
          onPick={(dish) => setAdded([...added, { id: crypto.randomUUID(), dish }])}
        />
      ) : (
        <EmptyNote>This order is {data.status}.</EmptyNote>
      )}

      <Panel title={data ? data.reference : "New order"}>
        <div className="space-y-3">
          <div className="flex gap-2">
            {(["dine_in", "takeout"] as const).map((option) => (
              <Button
                key={option}
                variant={orderType === option ? "default" : "outline"}
                className="h-11 flex-1"
                aria-pressed={orderType === option}
                disabled={!isOpen || lines.length > 0}
                onClick={() => setType(option)}
              >
                {option === "dine_in" ? "Dine-in" : "Takeout"}
              </Button>
            ))}
          </div>
          {orderType === "dine_in" && (
            <FormField
              label="Table number"
              value={tableNo}
              maxLength={20}
              disabled={!isOpen}
              onChange={(event) => setTable(event.target.value)}
            />
          )}

          {lines.length === 0 && <p className="text-muted-foreground">No dishes yet.</p>}
          <ul className="divide-y">
            {groupLines(lines).map((group) => (
              <li key={group.ids[0]} className="flex items-center justify-between gap-2 py-2">
                <span className={group.cancelled ? "line-through opacity-60" : ""}>
                  <span className="font-medium">
                    {group.ids.length} × {group.name}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {pesoExact(group.price * group.ids.length)}
                    {group.cancelled
                      ? ", cancelled"
                      : group.ready
                        ? ", ready"
                        : group.sent
                          ? ", sent to kitchen"
                          : ""}
                  </span>
                </span>
                {!group.sent && !group.cancelled && isOpen && (
                  <Button
                    variant="outline"
                    className="h-11 bg-card"
                    disabled={busy}
                    aria-label={`Remove one ${group.name}`}
                    onClick={() => takeOff(group.ids[group.ids.length - 1]!)}
                  >
                    −1
                  </Button>
                )}
              </li>
            ))}
          </ul>

          <p className="flex justify-between border-t pt-3 text-lg font-semibold">
            <span>{data?.status === "paid" ? "Paid" : "Total"}</span>
            <span>{pesoExact(data?.total ?? subtotal)}</span>
          </p>
          {data && data.refund > 0 && (
            <p className="font-medium text-destructive">
              To return to the customer: {pesoExact(data.refund)}
            </p>
          )}
          {data?.cancelWaiting && (
            <p className="text-sm font-medium text-warning">
              A cancellation is waiting for the manager.
            </p>
          )}
          {failed && <StaleNote />}
          <FormError message={problem} />

          {isOpen && (
            <div className="grid gap-2">
              <Button
                className="h-11"
                disabled={busy || unsent.length === 0}
                onClick={() =>
                  void run(async () => {
                    await store();
                    const result = await send.mutateAsync(id);
                    toast.success(
                      result.warnings > 0
                        ? "Sent to the kitchen. Stock was short or unknown, so the manager is told."
                        : "Sent to the kitchen.",
                    );
                  })
                }
              >
                Send to kitchen
              </Button>
              <Button
                variant="outline"
                className="h-11 bg-card"
                disabled={busy || (added.length === 0 && table === null) || live.length === 0}
                onClick={() =>
                  void run(async () => {
                    await store();
                    toast.success("Order saved.");
                  })
                }
              >
                Save for later
              </Button>
              {can("pos.pay") && (
                <Button
                  variant="secondary"
                  className="h-11"
                  disabled={busy || live.length === 0 || data?.cancelWaiting}
                  onClick={() =>
                    void run(async () => {
                      await store();
                      setPaying(true);
                    })
                  }
                >
                  Take payment
                </Button>
              )}
            </div>
          )}

          {isOpen && live.length > 1 && (
            <SplitDialog
              lines={live}
              disabled={busy || Boolean(data?.cancelWaiting)}
              onSplit={{
                save: async () => {
                  await store();
                  return id;
                },
                open: onOpen,
              }}
            />
          )}
          {data && data.status === "open" && can("pos.manage") && (
            <DiscountDialog orderId={id} current={data.managerDiscount} />
          )}
          {data && live.some((line) => line.sent) && !data.cancelWaiting && (
            <CancelDialog
              orderId={id}
              lines={live.filter((line) => line.sent)}
              paid={data.status === "paid"}
            />
          )}
          {data && <OrderSlip order={data} />}
        </div>
      </Panel>

      {data && <PaymentDialog order={data} open={paying} onClose={() => setPaying(false)} />}
    </div>
  );
}
