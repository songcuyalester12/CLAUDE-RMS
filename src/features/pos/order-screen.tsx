import { useQuery } from "@tanstack/react-query";
import { Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { EmptyNote } from "@/components/shared/page-intro";
import { FormError, FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { useRecordAction } from "@/lib/database";
import { checkOnline, useOnline } from "@/lib/online";
import { pesoExact } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CancelDialog } from "./cancel-dialog";
import { ChoiceDialog } from "./choice-dialog";
import { DiscountDialog } from "./discount-dialog";
import { SplitDialog } from "./split-dialog";
import { DeliveryFields, ExtraDialog, MergeDialog, NoteDialog } from "./line-dialogs";
import { groupLines, type Serving } from "./group-lines";
import { MenuPicker } from "./menu-picker";
import { OfflinePaymentDialog } from "./offline-payment-dialog";
import { useOutbox } from "./outbox";
import { StaleNote } from "./stale-note";
import { TextAreaField } from "@/components/shared/text-area-field";
import { PrintButtons } from "./print-buttons";
import { kitchenLine } from "./slip-lines";
import { print, usePrinter } from "@/features/printing/printer";
import { kitchenSlip } from "@/features/printing/slips";
import { OrderLoyalty } from "@/features/loyalty/order-loyalty";
import { PaymentDialog } from "./payment-dialog";
import { methodName, methods, type Method } from "./payments";
import { promoSavings } from "./pos-view";
import {
  dishName,
  noteQuery,
  setOrderNote,
  orderQuery,
  ordersQuery,
  floorQuery,
  posMenuQuery,
  offlineSetupQuery,
  shiftQuery,
  orderPlace,
  readOrder,
  saveOrder,
  sendOrder,
  setDelivery,
  setSoldOut,
  type Delivery,
  type OrderType,
  type Pick,
  type SellableSize,
} from "./pos-service";
import { tableLabel } from "./table-label";
import { servingsLeft } from "./stock-left";

interface Added {
  id: string;
  dish: SellableSize;
  note?: string | null;
  parentId?: string | null;
  picks?: Pick[] | undefined;
  choices?: string[] | undefined;
}

/** One order: pick dishes, send them to the kitchen, take payment. */
export function OrderScreen({
  id,
  branchId,
  onUnsaved,
  onOpen,
  startTable,
  search,
}: {
  id: string;
  branchId: string;
  /** Told whether dishes are on the screen that are not saved yet. */
  onUnsaved: (unsaved: boolean) => void;
  /** Shows another order. */
  onOpen: (id: string) => void;
  /** Filled in when the order was started from the table map. */
  startTable?: string | undefined;
  /** The dish name typed in the top bar. */
  search: string;
}) {
  const { can } = useAccess();
  const printer = usePrinter();
  const menu = useQuery(posMenuQuery(branchId));
  const floor = useQuery(floorQuery(branchId));
  const list = useQuery(ordersQuery(branchId));
  // A new order is not in the database until it is first saved.
  const [saved, setSaved] = useState(false);
  const exists = saved || (list.data?.some((entry) => entry.id === id) ?? false);
  const order = useQuery({ ...orderQuery(id), enabled: exists });
  const save = useRecordAction(saveOrder);
  const send = useRecordAction(sendOrder);
  const deliver = useRecordAction(setDelivery);
  const soldOut = useRecordAction(setSoldOut);
  const [added, setAdded] = useState<Added[]>([]);
  // Null until typed, so that what is saved keeps showing.
  const [delivery, setDeliveryFields] = useState<Delivery | null>(null);
  const [type, setType] = useState<OrderType>("dine_in");
  const [table, setTable] = useState<string | null>(startTable ?? null);
  // Null until typed, so that the saved note keeps showing.
  const [note, setNote] = useState<string | null>(null);
  const savedNote = useQuery({ ...noteQuery(id), enabled: exists });
  const saveNote = useRecordAction(setOrderNote);
  const noteText = note ?? savedNote.data ?? "";
  const [paying, setPaying] = useState(false);
  const [payingOffline, setPayingOffline] = useState(false);
  const setup = useQuery({ ...offlineSetupQuery(branchId), enabled: can("pos.pay") });
  const shift = useQuery({ ...shiftQuery(branchId), enabled: can("pos.pay") });
  const outbox = useOutbox();
  const [method, setMethod] = useState<Method>("cash");
  // The bundle waiting for its flavor, and the dish it is an extra for.
  const [choosing, setChoosing] = useState<SellableSize | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const data = order.data;
  const unsaved = added.length > 0 || note !== null;
  useEffect(() => onUnsaved(unsaved), [unsaved, onUnsaved]);
  const orderType = data?.orderType ?? type;
  const tableNo = table ?? data?.tableNo ?? "";
  const isOpen = !data || data.status === "open";
  const online = useOnline();
  // Without internet only a new order can be sold; a saved one lives in the database.
  const offlineSale = !online && !exists && orderType !== "delivery" && can("pos.pay");
  const saving = save.isPending || send.isPending || deliver.isPending || saveNote.isPending;
  const busy = saving || (!online && !offlineSale);
  const needsInternet = saving || !online;
  const details: Delivery = delivery ?? {
    name: data?.customerName ?? "",
    phone: data?.customerPhone ?? "",
    address: data?.deliveryAddress ?? "",
    rider: data?.rider ?? "",
  };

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
        note: entry.note ?? null,
        parentId: entry.parentId ?? null,
        choices: entry.choices ?? [],
        picks: entry.picks ?? [],
      })),
  ];
  const live = lines.filter((line) => !line.cancelled);
  const unsent = live.filter((line) => !line.sent);
  const subtotal = live.reduce((sum, line) => sum + line.price, 0);
  // Sales waiting to upload have used stock that the database has not taken off yet.
  const waitingLines = outbox.sales
    .filter((sale) => sale.branchId === branchId)
    .flatMap((sale) => sale.lines.map((line) => ({ sizeId: line.size_id })));
  const leftOf = (dish: SellableSize) =>
    servingsLeft(dish, orderType, [...unsent, ...waitingLines]);
  const picked = new Map<string, number>();
  for (const line of live) picked.set(line.sizeId, (picked.get(line.sizeId) ?? 0) + 1);
  const savings = promoSavings(lines);
  // The dishes for this kind of order, with those that have run out marked.
  const offered = (menu.data ?? []).filter((dish) =>
    orderType === "dine_in" ? dish.dineIn : dish.takeout,
  );

  /** Saves what is on the screen, taking off `remove`. */
  async function store(remove: string[] = []) {
    const add = added
      .filter((entry) => !remove.includes(entry.id))
      .map((entry) => ({
        id: entry.id,
        sizeId: entry.dish.sizeId,
        note: entry.note ?? null,
        parentId: entry.parentId ?? null,
        picks: entry.picks,
      }));
    await save.mutateAsync({ id, branchId, orderType, tableNo, add, remove });
    setSaved(true);
    if (orderType === "delivery" && delivery) {
      await deliver.mutateAsync({ id, ...delivery });
      setDeliveryFields(null);
    }
    if (note !== null) {
      await saveNote.mutateAsync({ id, note });
      setNote(null);
    }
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
      checkOnline();
    }
  }

  /** More of the same, with the same note. */
  function addMore(
    count: number,
    sizeId: string,
    note: string | null,
    parentId: string | null,
    chosen: { picks?: Pick[] | undefined; choices?: string[] | undefined },
  ) {
    const dish = menu.data?.find((item) => item.sizeId === sizeId);
    if (!dish || dish.soldOut) return setProblem("This dish is not on sale now.");
    const left = leftOf(dish);
    if (left !== null && count > left) {
      return setProblem(left === 0 ? `No more ${dishName(dish)}.` : `Only ${left} more left.`);
    }
    setProblem(null);
    const more = Array.from({ length: count }, () => ({
      id: crypto.randomUUID(),
      dish,
      note,
      parentId,
      picks: chosen.picks,
      choices: chosen.choices,
    }));
    setAdded((current) => [...current, ...more]);
  }

  /** Writes a note on unsent servings, whether or not they are saved yet. */
  function writeNote(ids: readonly string[], note: string) {
    setAdded((current) =>
      current.map((entry) => (ids.includes(entry.id) ? { ...entry, note } : entry)),
    );
    const stored = (data?.lines ?? []).filter((line) => ids.includes(line.id));
    if (stored.length > 0) {
      void run(async () => {
        await save.mutateAsync({
          id,
          branchId,
          orderType,
          tableNo,
          add: stored.map((line) => ({ id: line.id, sizeId: line.sizeId, note })),
          remove: [],
        });
      });
    }
  }

  function takeOff(lineId: string) {
    // A dish that was never saved only has to leave the screen.
    if (added.some((entry) => entry.id === lineId)) {
      setAdded(added.filter((entry) => entry.id !== lineId && entry.parentId !== lineId));
    } else {
      void run(() => store([lineId]));
    }
  }

  const failed = menu.error ?? order.error;
  if (!menu.data || (exists && !data)) {
    return <EmptyNote>{failed ? "Could not load. Check the connection." : "Loading…"}</EmptyNote>;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
      {isOpen ? (
        <MenuPicker
          dishes={offered}
          search={search}
          picked={picked}
          leftOf={leftOf}
          branchId={branchId}
          allCategories={
            can("pos.manage") ? [...new Set(menu.data.map((dish) => dish.category))] : undefined
          }
          onPick={(dish) =>
            dish.choices.length > 0
              ? setChoosing(dish)
              : setAdded([...added, { id: crypto.randomUUID(), dish }])
          }
          {...(online &&
            (can("pos.pay") || can("pos.manage")) && {
              onSoldOut: (dish: SellableSize) =>
                void run(async () => {
                  await soldOut.mutateAsync({
                    branchId,
                    sizeId: dish.sizeId,
                    soldOut: !dish.soldOut,
                  });
                }),
            })}
        />
      ) : (
        <EmptyNote>This order is {data.status}.</EmptyNote>
      )}

      <Panel title={data ? data.reference : "New order"}>
        <div className="space-y-3">
          <div className="flex gap-2">
            {(["dine_in", "takeout", "delivery"] as const).map((option) => (
              <Button
                key={option}
                variant={orderType === option ? "default" : "outline"}
                className="h-11 flex-1"
                aria-pressed={orderType === option}
                disabled={!isOpen || lines.length > 0}
                onClick={() => setType(option)}
              >
                {option === "dine_in" ? "Dine-in" : option === "takeout" ? "Takeout" : "Delivery"}
              </Button>
            ))}
          </div>
          {orderType === "dine_in" &&
            (floor.data?.tables.length ? (
              <SelectField
                label="Table"
                value={tableNo}
                disabled={!isOpen}
                options={[
                  ...floor.data.tables.map((entry) => ({
                    value: entry.name,
                    label:
                      !entry.seated && entry.booking?.held
                        ? `${tableLabel(entry.name)} (reserved)`
                        : tableLabel(entry.name),
                  })),
                  // A table typed before the list was made stays as it is.
                  ...(tableNo && !floor.data.tables.some((entry) => entry.name === tableNo)
                    ? [{ value: tableNo, label: tableLabel(tableNo) }]
                    : []),
                ]}
                onChange={setTable}
              />
            ) : (
              <FormField
                label="Table"
                value={tableNo}
                maxLength={20}
                disabled={!isOpen}
                onChange={(event) => setTable(event.target.value)}
              />
            ))}

          {orderType === "delivery" && (
            <DeliveryFields value={details} disabled={!isOpen} onChange={setDeliveryFields} />
          )}

          {lines.length === 0 && <p className="text-muted-foreground">No dishes yet.</p>}
          <ul className="divide-y">
            {groupLines(lines).map((group) => (
              <li key={group.ids[0]} className="space-y-2 py-3">
                <div className="flex items-center gap-2">
                  <span
                    className={cn("min-w-0 flex-1", group.cancelled && "line-through opacity-60")}
                  >
                    <span className="block font-medium">{group.name}</span>
                    <span className="block text-sm text-muted-foreground">
                      {group.ids.length} × {pesoExact(group.price)}
                      {group.cancelled
                        ? ", cancelled"
                        : group.ready
                          ? ", ready"
                          : group.sent
                            ? group.inKitchen === false
                              ? ", not shown in kitchen"
                              : ", sent to kitchen"
                            : ""}
                    </span>
                    {group.parentId && (
                      <span className="block text-sm text-muted-foreground">
                        Extra for {lines.find((line) => line.id === group.parentId)?.name}
                      </span>
                    )}
                    {group.choices?.map((choice) => (
                      <span key={choice} className="block text-sm">
                        {choice}
                      </span>
                    ))}
                    {group.note && <span className="block text-sm font-medium">{group.note}</span>}
                  </span>
                  {!group.cancelled && isOpen && (
                    <span className="flex items-center gap-1">
                      {!group.sent && (
                        <Button
                          className="size-11 bg-brand-soft p-0 text-brand hover:bg-brand/20"
                          disabled={busy}
                          aria-label={`Remove one ${group.name}`}
                          onClick={() => takeOff(group.ids[group.ids.length - 1]!)}
                        >
                          <Minus aria-hidden="true" />
                        </Button>
                      )}
                      <span className="w-7 text-center font-semibold tabular-nums">
                        {group.ids.length}
                      </span>
                      <Button
                        className="size-11 bg-brand p-0 text-white hover:bg-brand/90"
                        disabled={busy}
                        aria-label={`Add one ${group.name}`}
                        onClick={() =>
                          addMore(
                            1,
                            group.sizeId,
                            group.note ?? null,
                            group.parentId ?? null,
                            group,
                          )
                        }
                      >
                        <Plus aria-hidden="true" />
                      </Button>
                    </span>
                  )}
                  <span className="w-20 text-right font-semibold tabular-nums">
                    {pesoExact(group.price * group.ids.length)}
                  </span>
                </div>
                {!group.cancelled && isOpen && (
                  <div className="flex flex-wrap gap-1">
                    <Button
                      variant="outline"
                      className="h-11 bg-card"
                      disabled={busy}
                      aria-label={`Add five ${group.name}`}
                      onClick={() =>
                        addMore(5, group.sizeId, group.note ?? null, group.parentId ?? null, group)
                      }
                    >
                      +5
                    </Button>
                    {!group.sent && (
                      <>
                        <NoteDialog
                          name={group.name}
                          note={group.note ?? ""}
                          onSave={(note) => writeNote(group.ids, note)}
                        />
                        {!group.parentId && (
                          <ExtraDialog
                            name={group.name}
                            dishes={offered
                              .filter((dish) => dish.choices.length === 0)
                              .map((dish) => ({
                                ...dish,
                                soldOut: dish.soldOut || leftOf(dish) === 0,
                              }))}
                            onPick={(dish) =>
                              setAdded((current) => [
                                ...current,
                                { id: crypto.randomUUID(), dish, parentId: group.ids[0]! },
                              ])
                            }
                          />
                        )}
                      </>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>

          <TextAreaField
            label="Note (optional)"
            placeholder="Type anything the staff should know"
            maxLength={200}
            value={noteText}
            disabled={!isOpen}
            onChange={(event) => setNote(event.target.value)}
          />

          {savings > 0 && (
            <p className="flex justify-between border-t pt-3 text-sm font-medium text-brand-text">
              <span>Promo savings</span>
              <span>-{pesoExact(savings)}</span>
            </p>
          )}
          <p className="flex items-center justify-between rounded-lg bg-accent px-3 py-3 font-semibold">
            <span>{data?.status === "paid" ? "Paid" : "Total"}</span>
            <span className="text-2xl font-bold tabular-nums">
              {pesoExact(data?.total ?? subtotal)}
            </span>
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
          {failed && online && <StaleNote />}
          {!online && isOpen && !offlineSale && (
            <p className="text-sm font-medium text-warning">
              {orderType === "delivery"
                ? "Delivery orders need internet."
                : "This order was saved before the internet stopped. Record its payment when the internet is back. Do not enter it again as a new order."}
            </p>
          )}
          <FormError message={problem} />

          {isOpen && (
            <div className="grid grid-cols-2 gap-2">
              {can("pos.pay") && (
                <>
                  <div
                    className="col-span-2 flex flex-wrap gap-2"
                    role="group"
                    aria-label="Way of paying"
                  >
                    {(online ? methods : (["cash", "gcash"] as const)).map((option) => (
                      <Button
                        key={option}
                        variant="outline"
                        className={cn(
                          "h-11 flex-1 bg-card px-2",
                          method === option && "border-brand bg-brand-soft text-brand",
                        )}
                        aria-pressed={method === option}
                        onClick={() => setMethod(option)}
                      >
                        {methodName[option]}
                      </Button>
                    ))}
                  </div>
                  <Button
                    className="col-span-2 h-14 bg-pos-action text-lg font-bold text-white hover:bg-pos-action/90"
                    disabled={busy || live.length === 0 || data?.cancelWaiting}
                    onClick={() => {
                      if (online) {
                        return void run(async () => {
                          await store();
                          setPaying(true);
                        });
                      }
                      if (!setup.data) {
                        return setProblem("This tablet is not ready for sales without internet.");
                      }
                      if (!shift.data) {
                        return setProblem("No shift was open when the internet stopped.");
                      }
                      setProblem(null);
                      setPayingOffline(true);
                    }}
                  >
                    Take payment
                  </Button>
                </>
              )}
              <Button
                className="h-12 bg-brand text-white hover:bg-brand/90"
                disabled={needsInternet || unsent.length === 0}
                onClick={() =>
                  void run(async () => {
                    // Noted before saving, which moves them off the screen's own list.
                    const going = new Set(unsent.map((line) => line.id));
                    await store();
                    const result = await send.mutateAsync(id);
                    if (printer.connected && printer.settings.kitchenOnSend) {
                      // The order is sent even when the paper fails.
                      void readOrder(id)
                        .then((sentOrder) =>
                          print(
                            kitchenSlip(
                              orderPlace(sentOrder),
                              sentOrder.reference,
                              sentOrder.lines
                                .filter((line) => going.has(line.id))
                                .map((line) => kitchenLine(line, sentOrder.lines)),
                              new Date(),
                              noteText,
                            ),
                          ),
                        )
                        .catch((error: Error) => toast.error(error.message));
                    }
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
                className="h-12 bg-card"
                disabled={
                  needsInternet ||
                  (added.length === 0 && table === null && delivery === null && note === null) ||
                  live.length === 0
                }
                onClick={() =>
                  void run(async () => {
                    await store();
                    toast.success("Order saved.");
                  })
                }
              >
                Save for later
              </Button>
            </div>
          )}

          {isOpen && live.length > 1 && (
            <SplitDialog
              lines={live}
              disabled={needsInternet || Boolean(data?.cancelWaiting)}
              onSplit={{
                save: async () => {
                  await store();
                  return id;
                },
                open: onOpen,
              }}
            />
          )}
          {data && data.status === "open" && (
            <MergeDialog
              order={data}
              others={(list.data ?? [])
                .filter(
                  (other) =>
                    other.id !== id && other.status === "open" && other.orderType === orderType,
                )
                .map((other) => ({
                  id: other.id,
                  label: `${orderPlace(other)}, ${other.reference}`,
                }))}
              disabled={needsInternet || added.length > 0 || data.cancelWaiting}
              onMerged={onOpen}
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
          {data && data.status !== "cancelled" && can("pos.pay") && (
            <OrderLoyalty
              orderId={id}
              branchId={branchId}
              paid={data.status === "paid"}
              unsaved={added.length > 0}
            />
          )}
          {data && (
            <PrintButtons
              order={data}
              unsaved={added.length > 0}
              save={() => store()}
              note={noteText}
              canPrice={can("pos.pay")}
            />
          )}
        </div>
      </Panel>

      <ChoiceDialog
        dish={choosing}
        onClose={() => setChoosing(null)}
        onAdd={(picks, names) => {
          setAdded((current) => [
            ...current,
            { id: crypto.randomUUID(), dish: choosing!, picks, choices: names },
          ]);
          setChoosing(null);
        }}
      />
      <OfflinePaymentDialog
        open={payingOffline}
        onClose={() => setPayingOffline(false)}
        onSaved={() => {
          setAdded([]);
          setNote(null);
          setTable(null);
        }}
        details={
          setup.data && orderType !== "delivery"
            ? {
                branchId,
                orderType,
                tableNo,
                note: noteText,
                lines: live,
                combos: new Set(
                  menu.data.filter((dish) => dish.kind === "combo").map((dish) => dish.sizeId),
                ),
                setup: setup.data,
                method: method === "gcash" ? "gcash" : "cash",
              }
            : null
        }
      />
      {data && (
        <PaymentDialog
          order={data}
          open={paying}
          onClose={() => setPaying(false)}
          method={method}
        />
      )}
    </div>
  );
}
