import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { EmptyNote } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { formatDateTime, manilaToday } from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
  bookTable,
  cancelBooking,
  customerLeft,
  floorQuery,
  seatBooking,
  type Floor,
} from "./pos-service";
import { tableLabel } from "./table-label";

interface OpenOrder {
  id: string;
  tableNo: string | null;
  count: number;
  ready: number;
}

const failed = (error: Error) => toast.error(error.message);

/** Every table: free, taken or reserved, and the bookings to come. */
export function TableMap({
  branchId,
  orders,
  onOpen,
  onNew,
}: {
  branchId: string;
  orders: readonly OpenOrder[];
  onOpen: (id: string) => void;
  onNew: (table: string) => void;
}) {
  const floor = useQuery(floorQuery(branchId));
  const left = useRecordAction(customerLeft);
  const seat = useRecordAction(seatBooking);
  if (!floor.data) return <EmptyNote>{floor.error?.message ?? "Loading…"}</EmptyNote>;

  const named = new Set(floor.data.tables.map((table) => table.name));
  // A table typed by hand is still shown while it has an order.
  const typed: Floor["tables"] = [...new Set(orders.map((order) => order.tableNo))]
    .filter((name): name is string => name !== null && !named.has(name))
    .map((name) => ({ id: null, name, seated: true, booking: null }));

  return (
    <div className="space-y-4">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {[...floor.data.tables, ...typed].map((table) => {
          const here = orders.filter((order) => order.tableNo === table.name);
          const dishes = here.reduce((sum, order) => sum + order.count, 0);
          const ready = here.reduce((sum, order) => sum + order.ready, 0);
          const booking = table.booking;
          const reserved = !table.seated && booking?.held === true;
          return (
            <li key={table.name} className="flex flex-col gap-1">
              <button
                type="button"
                className={cn(
                  "min-h-24 w-full flex-1 rounded-lg border-2 bg-card p-2 text-center",
                  table.seated && "border-primary bg-primary/10",
                  reserved && "border-destructive bg-destructive/10",
                )}
                onClick={() => {
                  if (here[0]) onOpen(here[0].id);
                  else if (reserved) toast.info("Reserved. Press Guest arrived first.");
                  else onNew(table.name);
                }}
              >
                <span className="block text-lg font-semibold">{tableLabel(table.name)}</span>
                <span className="block text-sm text-muted-foreground">
                  {dishes > 0
                    ? `${dishes} ${dishes === 1 ? "dish" : "dishes"}${ready ? `, ${ready} ready` : ""}`
                    : table.seated
                      ? "Customer still here"
                      : reserved
                        ? "Reserved"
                        : "Free"}
                </span>
                {here.length > 1 && <span className="block text-sm">{here.length} bills</span>}
                {booking && (
                  <span className="block text-sm font-medium">
                    {booking.name}, {booking.guests} guests
                    <span className="block">{formatDateTime(booking.at)}</span>
                  </span>
                )}
              </button>
              {table.seated && (
                <Button
                  variant="outline"
                  className="h-11 bg-card"
                  // Not before the bill is paid.
                  disabled={dishes > 0 || left.isPending}
                  onClick={() =>
                    void left.mutateAsync({ branchId, table: table.name }).catch(failed)
                  }
                >
                  {dishes > 0 ? "Not yet paid" : "Customer left"}
                </Button>
              )}
              {reserved && (
                <Button
                  className="h-11"
                  disabled={seat.isPending}
                  onClick={() =>
                    void seat
                      .mutateAsync(booking.id)
                      .then(() => onNew(table.name))
                      .catch(failed)
                  }
                >
                  Guest arrived
                </Button>
              )}
              {table.id && <Reserve tableId={table.id} name={table.name} />}
            </li>
          );
        })}
      </ul>

      <Panel title="Bookings" description="A table is held from two hours before its booking.">
        {floor.data.upcoming.length === 0 ? (
          <p className="text-muted-foreground">No bookings.</p>
        ) : (
          <ul className="divide-y">
            {floor.data.upcoming.map((booking) => (
              <li
                key={booking.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span>
                  <span className="font-medium">
                    {formatDateTime(booking.at)}, {tableLabel(booking.tableName)}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {[booking.name, `${booking.guests} guests`, booking.phone, booking.note]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </span>
                <CancelBooking id={booking.id} name={booking.name} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function Reserve({ tableId, name }: { tableId: string; name: string }) {
  return (
    <FormDialog
      title={`Reserve ${tableLabel(name)}`}
      description="Advance booking"
      trigger={
        <Button variant="outline" className="h-11 bg-card">
          Reserve
        </Button>
      }
    >
      {(close) => <BookingForm tableId={tableId} close={close} />}
    </FormDialog>
  );
}

function BookingForm({ tableId, close }: { tableId: string; close: () => void }) {
  const book = useRecordAction(bookTable);
  const [id] = useState(() => crypto.randomUUID());
  const [form, setForm] = useState({
    name: "",
    phone: "",
    date: manilaToday(),
    time: "",
    guests: "2",
    note: "",
  });
  const [problem, setProblem] = useState<string | null>(null);
  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (event: { target: { value: string } }) =>
      setForm({ ...form, [key]: event.target.value }),
  });

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(null);
        book
          .mutateAsync({
            id,
            tableId,
            name: form.name,
            phone: form.phone,
            guests: Number(form.guests),
            // The restaurant's own time, whatever the device is set to.
            at: `${form.date}T${form.time}:00+08:00`,
            note: form.note,
          })
          .then(() => {
            toast.success("Table reserved.");
            close();
          })
          .catch((error: Error) => setProblem(error.message));
      }}
    >
      <FormField label="Customer name" required maxLength={60} {...field("name")} />
      <FormField label="Phone" type="tel" maxLength={30} {...field("phone")} />
      <FormField label="Date" type="date" required min={manilaToday()} {...field("date")} />
      <FormField label="Time" type="time" required {...field("time")} />
      <FormField
        label="Number of guests"
        type="number"
        min={1}
        max={200}
        required
        {...field("guests")}
      />
      <FormField label="Note" maxLength={200} {...field("note")} />
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={book.isPending}>
        Reserve
      </Button>
    </form>
  );
}

function CancelBooking({ id, name }: { id: string; name: string }) {
  const cancel = useRecordAction(cancelBooking);
  return (
    <FormDialog
      title="Cancel this booking?"
      description={name}
      trigger={
        <Button variant="outline" className="h-11 bg-card">
          Cancel booking
        </Button>
      }
    >
      {(close) => (
        <Button
          variant="destructive"
          className="h-11 w-full"
          disabled={cancel.isPending}
          onClick={() => void cancel.mutateAsync(id).catch(failed).finally(close)}
        >
          Yes, cancel it
        </Button>
      )}
    </FormDialog>
  );
}
