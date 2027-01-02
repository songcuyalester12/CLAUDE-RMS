import { useQuery } from "@tanstack/react-query";
import { Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError } from "@/components/shared/form-field";
import { EmptyNote } from "@/components/shared/page-intro";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAccess } from "@/features/access/access-context";
import { useRecordAction } from "@/lib/database";
import { checkOnline, useOnline } from "@/lib/online";
import { pesoExact } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CancelDialog } from "./cancel-dialog";
import { CashPanel } from "./cash-panel";
import { ChoiceDialog } from "./choice-dialog";
import { chosenOptions } from "./dish-options";
import { DiscountDialog } from "./discount-dialog";
import { SplitDialog } from "./split-dialog";
import { DeliveryFields, ExtraDialog, MergeDialog, NoteDialog } from "./line-dialogs";
import { groupLines, type Serving } from "./group-lines";
import { keepSale } from "./keep-sale";
import { MenuPicker } from "./menu-picker";
import { OfflinePaymentDialog } from "./offline-payment-dialog";
import { priceSale } from "./offline-price";
import { useOutbox, type Sale } from "./outbox";
import { StaleNote } from "./stale-note";
import { TextAreaField } from "@/components/shared/text-area-field";
import { PrintButtons } from "./print-buttons";
import { PrintOrderButton } from "./print-order-button";
import { receiptOf } from "./receipt";
import { kitchenLine, slipLines } from "./slip-lines";
import { print, usePrinter } from "@/features/printing/printer";
import { kitchenSlip } from "@/features/printing/slips";
import { OrderLoyalty } from "@/features/loyalty/order-loyalty";
import { PaymentDialog } from "./payment-dialog";
import { usePayWays } from "./pay-ways";
import { methodName, type Method } from "./payments";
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
  payOrder,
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
  options?: string[] | undefined;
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
  const { can, access } = useAccess();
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
  // A cash sale taken with one tap without internet, shown until closed.
  const [kept, setKept] = useState<Sale | null>(null);
  const [cash, setCash] = useState("");
  // The dish whose extra buttons are open.
  const [openLine, setOpenLine] = useState<string | null>(null);
  const pay = useRecordAction(payOrder);
  const setup = useQuery({ ...offlineSetupQuery(branchId), enabled: can("pos.pay") });
  const shift = useQuery({ ...shiftQuery(branchId), enabled: can("pos.pay") });
  const outbox = useOutbox();
  const [wanted, setMethod] = useState<Method>("cash");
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
  const ways = usePayWays(branchId);
  // Without internet only cash and GCash can be taken.
  const payable = ways.filter(
    (way) => way.enabled && (online || way.method === "cash" || way.method === "gcash"),
  );
  // A way switched off, or not possible without internet, falls back to cash.
  const method = payable.some((way) => way.method === wanted) ? wanted : "cash";
  // Without internet only a new order can be sold; a saved one lives in the database.
  const offlineSale = !online && !exists && orderType !== "delivery" && can("pos.pay");
  const saving =
    save.isPending || send.isPending || deliver.isPending || saveNote.isPending || pay.isPending;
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
      .map((entry) => {
        const own = chosenOptions(entry.dish.options, entry.options ?? []);
        return {
          id: entry.id,
          sizeId: entry.dish.sizeId,
          name: dishName(entry.dish),
          price: entry.dish.price + own.extra,
          regularPrice:
            entry.dish.regularPrice === null ? null : entry.dish.regularPrice + own.extra,
          sent: false,
          cancelled: false,
          note: entry.note ?? null,
          parentId: entry.parentId ?? null,
          choices: entry.choices ?? own.names,
          picks: entry.picks ?? [],
          options: entry.options ?? [],
        };
      }),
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

  const combos = new Set(
    (menu.data ?? []).filter((dish) => dish.kind === "combo").map((dish) => dish.sizeId),
  );
  // The amount to collect, worked out as the database does. A manager's discount is left to it.
  const priced =
    setup.data && !data?.managerDiscount
      ? priceSale(
          live.map((line) => ({
            id: line.id,
            price: line.price,
            regularPrice: line.regularPrice,
            isCombo: combos.has(line.sizeId),
            discounted: false,
          })),
          setup.data,
          orderType === "dine_in" ? "dine_in" : "takeout",
        )
      : null;
  // Service charge is only stored at payment, so an open order is priced here.
  const total = (isOpen ? priced?.total : data.total) ?? data?.total ?? subtotal;
  // Cash can finish here with one tap; anything else opens the payment window.
  const oneTap = can("pos.pay") && method === "cash" && priced !== null;
  const offlineDetails =
    setup.data && orderType !== "delivery"
      ? {
          branchId,
          orderType,
          tableNo,
          note: noteText,
          lines: live,
          combos,
          setup: setup.data,
          method: method === "gcash" ? ("gcash" as const) : ("cash" as const),
        }
      : null;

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
        options: entry.options,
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
    chosen: {
      picks?: Pick[] | undefined;
      choices?: string[] | undefined;
      options?: string[] | undefined;
    },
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
      options: chosen.options,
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

  /** Prints the kitchen's paper for dishes just sent, where the counter printer does that. */
  function printForKitchen(going: ReadonlySet<string>) {
    if (going.size === 0 || !printer.connected || !printer.settings.kitchenOnSend) return;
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

  function afterOfflineSale() {
    setAdded([]);
    setNote(null);
    setTable(null);
    setCash("");
  }

  /** Opens the payment window, for cards, split bills and ways of paying other than cash. */
  function openPayment() {
    if (online) {
      return void run(async () => {
        await store();
        setPaying(true);
      });
    }
    if (!setup.data) return setProblem("This tablet is not ready for sales without internet.");
    if (!shift.data) return setProblem("No shift was open when the internet stopped.");
    setProblem(null);
    setKept(null);
    setPayingOffline(true);
  }

  function takePayment() {
    if (!oneTap) return openPayment();
    // With nothing to pay there is no money to type in.
    if (total > 0 && cash === "") return setProblem("Tap the cash received first.");
    const received = Number(cash);
    if (received < total) return setProblem("The cash received is less than the total.");
    if (!online) {
      if (!offlineDetails) return openPayment();
      if (!shift.data) return setProblem("No shift was open when the internet stopped.");
      return void run(async () => {
        const sale = keepSale(
          { ...offlineDetails, holders: [], received, reference: "", at: new Date() },
          printer,
          header,
        );
        afterOfflineSale();
        setKept(sale);
        setPayingOffline(true);
      });
    }
    void run(async () => {
      const going = new Set(unsent.map((line) => line.id));
      await store();
      await pay.mutateAsync({
        id,
        parts: [{ method: "cash", amount: total, received, reference: null }],
        cardholders: [],
        expectedTotal: total,
      });
      setCash("");
      printForKitchen(going);
      printReceipt();
    });
  }

  const header = {
    name: access.branches[0]?.restaurantName ?? "",
    cashier: access.fullName,
  };

  /** Prints the receipt by itself, when that is switched on. */
  function printReceipt() {
    if (!printer.connected || !printer.settings.receiptOnPay) return;
    // The money is taken even when the paper fails.
    void readOrder(id)
      .then((paid) => print(receiptOf(paid, { ...header, details: printer.settings.details })))
      .catch((error: Error) => toast.error(error.message));
  }

  function sendToKitchen() {
    void run(async () => {
      // Noted before saving, which moves them off the screen's own list.
      const going = new Set(unsent.map((line) => line.id));
      await store();
      const result = await send.mutateAsync(id);
      printForKitchen(going);
      toast.success(
        result.warnings > 0
          ? "Sent to the kitchen. Stock was short or unknown, so the manager is told."
          : "Sent to the kitchen.",
      );
    });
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

  const cashPaid = (data?.payments ?? [])
    .filter((payment) => payment.method === "cash")
    .reduce((sum, payment) => sum + payment.amount, 0);
  const change = data?.received == null ? 0 : data.received - cashPaid;
  const sendButton = (className: string) => (
    <Button
      className={cn("h-11 bg-brand px-2 text-white hover:bg-brand/90", className)}
      disabled={needsInternet || unsent.length === 0}
      onClick={sendToKitchen}
    >
      Send to kitchen
    </Button>
  );
  const loyalty = data && data.status !== "cancelled" && can("pos.pay") && (
    <OrderLoyalty
      orderId={id}
      branchId={branchId}
      paid={data.status === "paid"}
      unsaved={added.length > 0}
    />
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_25rem] lg:grid-rows-[minmax(0,1fr)] lg:gap-0">
      <div className="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:px-2.5 lg:pb-2.5">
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
              dish.choices.length > 0 || dish.options.length > 0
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
      </div>

      <section
        aria-label={data ? data.reference : "New order"}
        className="flex flex-col gap-1.5 rounded-xl border bg-card p-2.5 lg:min-h-0 lg:rounded-none lg:border-y-0 lg:border-r-0"
      >
        <div className="flex items-center gap-1.5">
          {(["dine_in", "takeout", "delivery"] as const).map((option) => (
            <Button
              key={option}
              variant={orderType === option ? "default" : "outline"}
              className="h-11 flex-1 px-2"
              aria-pressed={orderType === option}
              disabled={!isOpen || lines.length > 0}
              onClick={() => setType(option)}
            >
              {option === "dine_in" ? "Dine-in" : option === "takeout" ? "Takeout" : "Delivery"}
            </Button>
          ))}
          {orderType === "dine_in" && (
            <div className="w-28 shrink-0">
              {floor.data?.tables.length ? (
                <SelectField
                  label="Table"
                  hideLabel
                  placeholder="Table"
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
                <Input
                  aria-label="Table"
                  placeholder="Table"
                  className="h-11 bg-card text-base"
                  value={tableNo}
                  maxLength={20}
                  disabled={!isOpen}
                  onChange={(event) => setTable(event.target.value)}
                />
              )}
            </div>
          )}
        </div>

        <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {data && <p className="text-sm font-semibold">{data.reference}</p>}
          {orderType === "delivery" && (
            <DeliveryFields value={details} disabled={!isOpen} onChange={setDeliveryFields} />
          )}
          {isOpen && lines.length === 0 && (
            <p className="py-3 text-muted-foreground">Tap a dish to add it.</p>
          )}
          <ul className="divide-y">
            {groupLines(lines).map((group) => {
              const key = group.ids[0]!;
              const editable = !group.cancelled && isOpen;
              return (
                <li key={key} className="space-y-1.5 py-1.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className={cn(
                        "min-h-11 min-w-0 flex-1 rounded text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                        group.cancelled && "line-through opacity-60",
                      )}
                      disabled={!editable}
                      aria-expanded={openLine === key}
                      aria-label={`More for ${group.name}`}
                      onClick={() => setOpenLine(openLine === key ? null : key)}
                    >
                      <span className="block leading-tight font-medium">{group.name}</span>
                      <span className="block text-sm text-muted-foreground">
                        {pesoExact(group.price)}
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
                      {group.note && (
                        <span className="block text-sm font-medium">{group.note}</span>
                      )}
                    </button>
                    {editable && !group.sent && (
                      <Button
                        className="size-11 bg-brand-soft p-0 text-brand hover:bg-brand/20"
                        disabled={busy}
                        aria-label={`Remove one ${group.name}`}
                        onClick={() => takeOff(group.ids[group.ids.length - 1]!)}
                      >
                        <Minus aria-hidden="true" />
                      </Button>
                    )}
                    <span className="w-6 text-center font-semibold tabular-nums">
                      {group.ids.length}
                    </span>
                    {editable && (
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
                    )}
                    <span className="w-20 text-right font-semibold tabular-nums">
                      {pesoExact(group.price * group.ids.length)}
                    </span>
                  </div>
                  {editable && openLine === key && (
                    <div className="flex flex-wrap gap-1 lg:flex-nowrap">
                      <Button
                        variant="outline"
                        className="h-11 bg-card"
                        disabled={busy}
                        aria-label={`Add five ${group.name}`}
                        onClick={() =>
                          addMore(
                            5,
                            group.sizeId,
                            group.note ?? null,
                            group.parentId ?? null,
                            group,
                          )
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
                                .filter(
                                  (dish) => dish.choices.length === 0 && dish.options.length === 0,
                                )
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
              );
            })}
          </ul>
          {noteText && <p className="py-1 text-sm font-medium">Note: {noteText}</p>}
          {savings > 0 && (
            <p className="flex justify-between py-1 text-sm font-medium text-brand-text">
              <span>Promo savings</span>
              <span>-{pesoExact(savings)}</span>
            </p>
          )}
          {isOpen && (priced?.service ?? 0) > 0 && (
            <p className="flex justify-between py-1 text-sm">
              <span>Service charge</span>
              <span>{pesoExact(priced!.service)}</span>
            </p>
          )}
          {isOpen && Boolean(data?.managerDiscount) && (
            <p className="py-1 text-sm font-medium text-brand-text">
              The manager's discount is taken off at payment.
            </p>
          )}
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
          {!isOpen && <div className="py-2">{loyalty}</div>}
        </div>
        <FormError message={problem} />

        {isOpen && (
          <div className="flex flex-wrap gap-1 lg:flex-nowrap">
            <FormDialog
              title="Note on the order"
              trigger={
                <Button variant="outline" className="h-11 flex-1 bg-card px-1.5">
                  {noteText ? "Note ✓" : "Note"}
                </Button>
              }
            >
              {(close) => (
                <div className="space-y-3">
                  <TextAreaField
                    label="Note (optional)"
                    placeholder="Type anything the staff should know"
                    maxLength={200}
                    value={noteText}
                    onChange={(event) => setNote(event.target.value)}
                  />
                  <Button className="h-11 w-full" onClick={close}>
                    Done
                  </Button>
                </div>
              )}
            </FormDialog>
            {can("pos.pay") && (
              <Button
                variant="outline"
                className="h-11 flex-1 bg-card px-1.5"
                disabled={busy || live.length === 0 || data?.cancelWaiting}
                onClick={openPayment}
              >
                Senior/PWD
              </Button>
            )}
            <PrintOrderButton
              className="h-11 flex-1 bg-card px-1.5"
              reference={data?.reference ?? "New order"}
              place={orderPlace({
                orderType,
                tableNo,
                customerName: details.name,
              })}
              lines={slipLines(
                live.map((line) => ({ ...line, note: line.note ?? null, amount: null })),
              )}
              total={total}
              header={header}
            />
            {can("pos.pay") && sendButton("flex-[1.4] px-1.5")}
            <FormDialog
              title="More for this order"
              trigger={
                <Button variant="outline" className="h-11 flex-1 bg-card px-1.5">
                  More ⋯
                </Button>
              }
            >
              {() => (
                <div className="space-y-3">
                  <Button
                    variant="outline"
                    className="h-11 w-full bg-card"
                    disabled={
                      needsInternet ||
                      (added.length === 0 &&
                        table === null &&
                        delivery === null &&
                        note === null) ||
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
                  {live.length > 1 && (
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
                  {data && (
                    <MergeDialog
                      order={data}
                      others={(list.data ?? [])
                        .filter(
                          (other) =>
                            other.id !== id &&
                            other.status === "open" &&
                            other.orderType === orderType,
                        )
                        .map((other) => ({
                          id: other.id,
                          label: `${orderPlace(other)}, ${other.reference}`,
                        }))}
                      disabled={needsInternet || added.length > 0 || data.cancelWaiting}
                      onMerged={onOpen}
                    />
                  )}
                  {data && can("pos.manage") && (
                    <DiscountDialog orderId={id} current={data.managerDiscount} />
                  )}
                  {data && live.some((line) => line.sent) && !data.cancelWaiting && (
                    <CancelDialog
                      orderId={id}
                      lines={live.filter((line) => line.sent)}
                      paid={false}
                    />
                  )}
                  {loyalty}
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
              )}
            </FormDialog>
          </div>
        )}

        <p className="flex items-center justify-between rounded-lg bg-accent px-3 py-1 font-semibold">
          <span>{data?.status === "paid" ? "Paid" : "Total"}</span>
          <span className="text-3xl font-bold tabular-nums">{pesoExact(total)}</span>
        </p>

        {isOpen && can("pos.pay") && (
          <>
            {oneTap && live.length > 0 && (
              <CashPanel total={total} value={cash} onChange={setCash} />
            )}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Way of paying">
              {payable.map(({ method: option }) => (
                <Button
                  key={option}
                  variant="outline"
                  className={cn(
                    "h-11 min-w-16 flex-1 bg-card px-1",
                    method === option && "border-brand bg-brand-soft text-brand",
                  )}
                  aria-pressed={method === option}
                  onClick={() => setMethod(option)}
                >
                  {methodName(option)}
                </Button>
              ))}
            </div>
            <Button
              className="h-14 shrink-0 bg-pos-action text-xl font-bold text-white hover:bg-pos-action/90"
              disabled={busy || live.length === 0 || data?.cancelWaiting}
              onClick={takePayment}
            >
              Take payment
            </Button>
          </>
        )}
        {isOpen && !can("pos.pay") && sendButton("h-14 shrink-0 text-lg font-bold")}

        {data && data.status === "paid" && (
          <>
            {change > 0 && (
              <p className="text-center text-3xl font-bold text-brand">
                Change {pesoExact(change)}
              </p>
            )}
            <PrintButtons
              order={data}
              unsaved={false}
              save={() => store()}
              note={noteText}
              canPrice={can("pos.pay")}
            />
            {live.some((line) => line.sent) && !data.cancelWaiting && (
              <CancelDialog orderId={id} lines={live.filter((line) => line.sent)} paid />
            )}
          </>
        )}
        {!isOpen && (
          <Button
            className="h-14 shrink-0 bg-pos-action text-xl font-bold text-white hover:bg-pos-action/90"
            onClick={() => onOpen(crypto.randomUUID())}
          >
            Next order
          </Button>
        )}
      </section>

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
        onOptions={(options) => {
          setAdded((current) => [
            ...current,
            { id: crypto.randomUUID(), dish: choosing!, options },
          ]);
          setChoosing(null);
        }}
      />
      <OfflinePaymentDialog
        open={payingOffline}
        onClose={() => {
          setPayingOffline(false);
          setKept(null);
        }}
        onSaved={afterOfflineSale}
        details={offlineDetails}
        paid={kept}
      />
      {data && (
        <PaymentDialog
          order={data}
          open={paying}
          onClose={() => setPaying(false)}
          method={method}
          branchId={branchId}
          onPaid={printReceipt}
        />
      )}
    </div>
  );
}
