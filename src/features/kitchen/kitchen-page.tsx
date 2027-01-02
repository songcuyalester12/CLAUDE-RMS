import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { BrandMark } from "@/components/layout/brand-mark";
import { useClosedMenu } from "@/components/layout/use-closed-menu";
import { UserMenu } from "@/components/layout/user-menu";
import { ViewAs } from "@/components/layout/view-as";
import { FormDialog } from "@/components/shared/form-dialog";
import { EmptyNote } from "@/components/shared/page-intro";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { print, usePrinter } from "@/features/printing/printer";
import { PrinterButton } from "@/features/printing/printer-button";
import { kitchenSlip } from "@/features/printing/slips";
import { useKitchenPrinting } from "@/features/printing/use-kitchen-printing";
import { RestockList, RestockSettings } from "@/features/restock/restock";
import { StaleNote } from "@/features/pos/stale-note";
import { StaffMealButton } from "@/features/staff-meal/staff-meal-button";
import { WastageButton } from "@/features/wastage/wastage-button";
import { useRecordAction } from "@/lib/database";
import { cn } from "@/lib/utils";
import { boardQuery, setReady } from "./kitchen-service";
import { StationDialog } from "./station-dialog";
import { minutesSince, sameDishes, ticketsFor, type Station, type Ticket } from "./tickets";
import { useChime } from "./use-chime";
import { tableLabel } from "@/features/pos/table-label";

/** After this many minutes a waiting order is marked late. */
const LATE_MINUTES = 15;

const stations: { id: Station; label: string }[] = [
  { id: "all", label: "All" },
  { id: "food", label: "Food" },
  { id: "drinks", label: "Drinks" },
];

const place = (order: { tableNo: string | null; orderType?: string }) =>
  order.orderType === "delivery"
    ? "Delivery"
    : order.tableNo
      ? tableLabel(order.tableNo)
      : "Takeout";

export function KitchenPage() {
  const { access, can } = useAccess();
  const branches = access.branches.filter((branch) => branch.isActive);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [station, setStation] = useState<Station>("all");
  const board = useQuery({ ...boardQuery(branchId), enabled: branchId !== "" });
  const mark = useRecordAction(setReady);
  const sound = useChime(board.data?.tickets);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);

  useKitchenPrinting({
    branchId,
    all: board.data?.tickets,
    shown: ticketsFor(board.data?.tickets ?? [], station),
    checkedAt: board.dataUpdatedAt,
    place,
  });

  useClosedMenu();
  const printer = usePrinter();

  if (!branchId) return <EmptyNote>You are not assigned to an active branch.</EmptyNote>;

  const set = (lineIds: string[], ready: boolean) =>
    void mark
      .mutateAsync({ branchId, lineIds, ready })
      .catch((error: Error) => toast.error(error.message));
  const reprint = (ticket: Ticket) =>
    void print(
      kitchenSlip(
        place(ticket),
        ticket.reference,
        ticket.lines.filter((line) => !line.cancelled),
        new Date(),
        ticket.note,
      ),
    ).catch((error: Error) => toast.error(error.message));
  const tickets = ticketsFor(board.data?.tickets ?? [], station);
  const today = board.data?.today;

  return (
    <div className="flex flex-col gap-2 lg:min-h-0 lg:flex-1 lg:gap-0">
      <div className="flex flex-wrap items-center gap-1.5 border-b bg-card px-2 py-1">
        <h1 className="sr-only">Kitchen Screen</h1>
        <SidebarTrigger
          className="hidden size-11 border lg:inline-flex [&_svg]:size-5"
          aria-label="Show or hide the menu"
        />
        <BrandMark className="size-9" />
        {stations.map((option) => (
          <Button
            key={option.id}
            variant={station === option.id ? "default" : "outline"}
            className="h-11"
            aria-pressed={station === option.id}
            onClick={() => setStation(option.id)}
          >
            {option.label}
          </Button>
        ))}
        <p className="flex-1 text-center text-lg font-bold" role="status">
          {board.data && `Waiting: ${tickets.length} ${tickets.length === 1 ? "order" : "orders"}`}
        </p>
        <RestockList key={branchId} branchId={branchId} station="kitchen" compact />
        {!sound.on && (
          <Button className="h-11" onClick={sound.turnOn}>
            Turn on sound
          </Button>
        )}
        <PrinterButton />
        <FormDialog
          title="More"
          trigger={
            <Button variant="outline" className="h-11 bg-card">
              More ▾
            </Button>
          }
        >
          {() => (
            <div className="grid gap-2">
              {can("staff_meal.record") && <StaffMealButton branchId={branchId} />}
              {can("wastage.record") && <WastageButton branchId={branchId} />}
              {can("pos.manage") && <StationDialog branchId={branchId} />}
              {can("pos.manage") && <RestockSettings branchId={branchId} />}
              {branches.length > 1 && (
                <SelectField
                  label="Branch"
                  value={branchId}
                  options={branches.map((branch) => ({
                    value: branch.id,
                    label: branchLabel(branch, access.branches),
                  }))}
                  onChange={setBranchId}
                />
              )}
              <div className="flex items-center justify-end gap-2">
                <ViewAs />
                <UserMenu />
              </div>
              {today && today.count > 0 && (
                <p className="text-sm text-muted-foreground">
                  Today: {today.count} ready, average {today.averageMinutes} min, longest{" "}
                  {today.longestMinutes} min
                </p>
              )}
              {board.data && board.data.recent.length > 0 && (
                <section>
                  <h2 className="font-semibold">Just marked ready</h2>
                  <ul className="divide-y">
                    {board.data.recent.map((line) => (
                      <li key={line.id} className="flex items-center justify-between gap-3 py-2">
                        <span>
                          {line.name}
                          <span className="block text-sm text-muted-foreground">
                            {place(line)}, {line.reference}
                          </span>
                        </span>
                        <Button
                          variant="outline"
                          className="h-11"
                          onClick={() => set([line.id], false)}
                        >
                          Undo
                        </Button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </FormDialog>
      </div>

      <div className="space-y-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:p-2.5">
        {board.error && board.data && <StaleNote />}
        {!board.data ? (
          <EmptyNote>{board.error?.message ?? "Loading…"}</EmptyNote>
        ) : tickets.length === 0 ? (
          <EmptyNote>Nothing is waiting.</EmptyNote>
        ) : (
          <ul className="grid gap-2.5 sm:grid-cols-2 lg:min-h-full lg:grid-cols-3 2xl:grid-cols-4">
            {tickets.map((ticket) => (
              <TicketCard
                key={ticket.orderId}
                ticket={ticket}
                now={now}
                onSet={set}
                onPrint={printer.connected ? () => reprint(ticket) : undefined}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const typeName = { dine_in: "DINE IN", takeout: "TAKEOUT", delivery: "DELIVERY" } as const;

function TicketCard({
  ticket,
  now,
  onSet,
  onPrint,
}: {
  ticket: Ticket;
  now: number;
  onSet: (lineIds: string[], ready: boolean) => void;
  /** Absent when no printer is connected. */
  onPrint: (() => void) | undefined;
}) {
  const waiting = ticket.lines.filter((line) => !line.ready);
  const oldest = waiting.map((line) => line.sentAt).sort()[0]!;
  const minutes = minutesSince(oldest, now);
  const toMake = waiting.filter((line) => !line.cancelled);
  const late = minutes >= LATE_MINUTES;
  return (
    <li
      className={cn("flex flex-col rounded-xl border-2 bg-card p-3", late && "border-destructive")}
    >
      <div className="flex items-start justify-between gap-3 pb-2">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold">{place(ticket)}</h2>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-xs font-bold text-white",
                ticket.orderType === "dine_in" ? "bg-brand" : "bg-pos-action",
              )}
            >
              {typeName[ticket.orderType]}
            </span>
            {ticket.reference}
          </p>
        </div>
        <p className={cn("shrink-0 text-2xl font-bold tabular-nums", late && "text-destructive")}>
          {minutes} min
        </p>
      </div>
      {ticket.note && (
        <p className="mb-1 rounded-md bg-accent px-3 py-2 text-lg font-semibold">{ticket.note}</p>
      )}
      <ul className="flex-1 divide-y border-t">
        {sameDishes(ticket.lines).map(({ line, ids }) => {
          const name = ids.length > 1 ? `${ids.length}× ${line.name}` : line.name;
          return (
            <li key={ids[0]}>
              <button
                type="button"
                className="flex min-h-14 w-full items-center gap-3 rounded py-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                disabled={line.ready}
                aria-label={
                  line.ready ? `Done: ${name}` : line.cancelled ? `Seen: ${name}` : `Ready: ${name}`
                }
                onClick={() => onSet(ids, true)}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-full border-2",
                    line.ready && "border-brand bg-brand text-white",
                    line.cancelled && !line.ready && "border-destructive text-destructive",
                  )}
                >
                  {line.ready ? <Check className="size-5" /> : line.cancelled ? "✕" : null}
                </span>
                <span className="min-w-0">
                  <span
                    className={cn(
                      "block text-xl leading-tight font-semibold",
                      (line.ready || line.cancelled) && "line-through opacity-50",
                    )}
                  >
                    {ids.length}× {line.name}
                  </span>
                  {line.forDish && (
                    <span className="block text-sm text-muted-foreground">With {line.forDish}</span>
                  )}
                  {line.note && <span className="block text-base font-semibold">{line.note}</span>}
                  {line.parts.map((part) => (
                    <span key={part} className="block text-base">
                      {part}
                    </span>
                  ))}
                  {line.cancelled && !line.ready && (
                    <span className="block font-semibold text-destructive">
                      Cancelled. Do not make. Tap when seen.
                    </span>
                  )}
                  {line.cancelAsked && !line.cancelled && (
                    <span className="block text-sm font-medium text-warning">
                      Cancellation waiting. Ask the manager.
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex gap-2 pt-2">
        {onPrint && (
          <Button variant="outline" className="h-12 bg-card px-5" onClick={onPrint}>
            Print
          </Button>
        )}
        <Button
          className="h-12 flex-1 bg-brand text-lg font-bold text-white hover:bg-brand/90"
          disabled={toMake.length === 0}
          onClick={() =>
            onSet(
              toMake.map((line) => line.id),
              true,
            )
          }
        >
          All ready
        </Button>
      </div>
    </li>
  );
}
