import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { PrinterButton } from "@/features/printing/printer-button";
import { useKitchenPrinting } from "@/features/printing/use-kitchen-printing";
import { RestockList, RestockSettings } from "@/features/restock/restock";
import { StaleNote } from "@/features/pos/stale-note";
import { StaffMealButton } from "@/features/staff-meal/staff-meal-button";
import { WastageButton } from "@/features/wastage/wastage-button";
import { useRecordAction } from "@/lib/database";
import { cn } from "@/lib/utils";
import { boardQuery, setReady } from "./kitchen-service";
import { StationDialog } from "./station-dialog";
import { minutesSince, ticketsFor, type Station, type Ticket } from "./tickets";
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

  if (!branchId) return <EmptyNote>You are not assigned to an active branch.</EmptyNote>;

  const set = (lineIds: string[], ready: boolean) =>
    void mark
      .mutateAsync({ branchId, lineIds, ready })
      .catch((error: Error) => toast.error(error.message));
  const tickets = ticketsFor(board.data?.tickets ?? [], station);
  const today = board.data?.today;

  return (
    <div className="space-y-4">
      <PageIntro title="Kitchen Screen">
        {!sound.on && (
          <Button className="h-11" onClick={sound.turnOn}>
            Turn on sound
          </Button>
        )}
        <PrinterButton />
        {can("staff_meal.record") && <StaffMealButton branchId={branchId} />}
        {can("wastage.record") && <WastageButton branchId={branchId} />}
        {can("pos.manage") && <StationDialog branchId={branchId} />}
        {can("pos.manage") && <RestockSettings branchId={branchId} />}
      </PageIntro>
      {branches.length > 1 && (
        <div className="max-w-xs">
          <SelectField
            label="Branch"
            value={branchId}
            options={branches.map((branch) => ({
              value: branch.id,
              label: branchLabel(branch, access.branches),
            }))}
            onChange={setBranchId}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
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
        {today && today.count > 0 && (
          <p className="ml-auto text-sm text-muted-foreground">
            Today: {today.count} ready, average {today.averageMinutes} min, longest{" "}
            {today.longestMinutes} min
          </p>
        )}
      </div>
      {board.error && board.data && <StaleNote />}

      <RestockList key={branchId} branchId={branchId} station="kitchen" />

      {!board.data ? (
        <EmptyNote>{board.error?.message ?? "Loading…"}</EmptyNote>
      ) : tickets.length === 0 ? (
        <EmptyNote>Nothing is waiting.</EmptyNote>
      ) : (
        <ul className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {tickets.map((ticket) => (
            <TicketCard key={ticket.orderId} ticket={ticket} now={now} onSet={set} />
          ))}
        </ul>
      )}

      {board.data && board.data.recent.length > 0 && (
        <section className="rounded-lg border bg-card p-4">
          <h2 className="mb-2 font-semibold">Just marked ready</h2>
          <ul className="divide-y">
            {board.data.recent.map((line) => (
              <li key={line.id} className="flex items-center justify-between gap-3 py-2">
                <span>
                  {line.name}
                  <span className="block text-sm text-muted-foreground">
                    {place(line)}, {line.reference}
                  </span>
                </span>
                <Button variant="outline" className="h-11" onClick={() => set([line.id], false)}>
                  Undo
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function TicketCard({
  ticket,
  now,
  onSet,
}: {
  ticket: Ticket;
  now: number;
  onSet: (lineIds: string[], ready: boolean) => void;
}) {
  const waiting = ticket.lines.filter((line) => !line.ready);
  const oldest = waiting.map((line) => line.sentAt).sort()[0]!;
  const minutes = minutesSince(oldest, now);
  const toMake = waiting.filter((line) => !line.cancelled);
  return (
    <li
      className={cn(
        "rounded-lg border-2 bg-card p-4",
        minutes >= LATE_MINUTES && "border-destructive",
      )}
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{place(ticket)}</h2>
          <p className="text-sm text-muted-foreground">{ticket.reference}</p>
        </div>
        <p
          className={cn(
            "text-xl font-semibold tabular-nums",
            minutes >= LATE_MINUTES && "text-destructive",
          )}
        >
          {minutes} min
        </p>
      </div>
      {ticket.note && (
        <p className="mb-2 rounded-md bg-accent px-3 py-2 text-lg font-semibold">{ticket.note}</p>
      )}
      <ul className="divide-y">
        {ticket.lines.map((line) => (
          <li key={line.id} className="flex items-center justify-between gap-3 py-2">
            <span>
              <span
                className={cn(
                  "text-lg font-medium",
                  (line.ready || line.cancelled) && "line-through opacity-60",
                )}
              >
                {line.name}
              </span>
              {line.forDish && (
                <span className="block text-sm text-muted-foreground">With {line.forDish}</span>
              )}
              {line.note && <span className="block text-base font-semibold">{line.note}</span>}
              {line.parts.length > 0 && (
                <span className="mt-1 block space-y-0.5 text-base">
                  {line.parts.map((part) => (
                    <span key={part} className="block">
                      {part}
                    </span>
                  ))}
                </span>
              )}
              {line.cancelled && !line.ready && (
                <span className="block font-semibold text-destructive">
                  Cancelled. Do not make.
                </span>
              )}
              {line.cancelAsked && !line.cancelled && (
                <span className="block text-sm font-medium text-warning">
                  Cancellation waiting. Ask the manager.
                </span>
              )}
            </span>
            {!line.ready && (
              <Button
                variant={line.cancelled ? "outline" : "default"}
                className="h-12 min-w-20"
                aria-label={line.cancelled ? `Seen: ${line.name}` : `Ready: ${line.name}`}
                onClick={() => onSet([line.id], true)}
              >
                {line.cancelled ? "OK" : "Ready"}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {toMake.length > 1 && (
        <Button
          variant="secondary"
          className="mt-2 h-12 w-full"
          onClick={() =>
            onSet(
              toMake.map((line) => line.id),
              true,
            )
          }
        >
          All ready
        </Button>
      )}
    </li>
  );
}
