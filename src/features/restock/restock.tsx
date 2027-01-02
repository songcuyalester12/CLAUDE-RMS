/** What needs restocking at one station. The list follows the stock, so nothing is ticked off by hand. */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { FormDialog } from "@/components/shared/form-dialog";
import { SearchBox } from "@/components/shared/search-box";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { call, useRecordAction } from "@/lib/database";
import { cn } from "@/lib/utils";
import { freshItems } from "./fresh";

export type RestockStation = "kitchen" | "counter";

const amount = z.coerce.number();
const itemSchema = z.object({
  id: z.string(),
  name: z.string(),
  unit: z.string(),
  onHand: amount,
  minimum: amount,
  status: z.enum(["out", "low"]),
  usedIn: z.array(z.string()),
});
type Item = z.infer<typeof itemSchema>;
const setupSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    unit: z.string(),
    handledBy: z.enum(["kitchen", "counter"]),
    minimum: amount,
    onHand: amount,
  }),
);
type Setting = z.infer<typeof setupSchema>[number];

const listQuery = (branchId: string, station: RestockStation) =>
  queryOptions({
    queryKey: ["restock", branchId, station],
    queryFn: async () =>
      z
        .array(itemSchema)
        .parse(await call("restock_list", { _branch_id: branchId, _station: station })),
    refetchInterval: 20_000,
  });

/** Browsers stay silent until the page has been tapped once. */
function useAlarm() {
  const audio = useRef<AudioContext | null>(null);
  useEffect(() => {
    const unlock = () => {
      audio.current ??= new AudioContext();
      void audio.current.resume();
    };
    window.addEventListener("pointerdown", unlock);
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);
  return () => {
    const context = audio.current;
    if (!context) return;
    for (const start of [0, 0.2, 0.4]) {
      const tone = context.createOscillator();
      tone.frequency.value = 660;
      tone.connect(context.destination);
      tone.start(context.currentTime + start);
      tone.stop(context.currentTime + start + 0.14);
    }
  };
}

function Rows({ items }: { items: Item[] }) {
  return (
    <ul className="divide-y">
      {items.map((item) => (
        <li key={item.id} className="flex items-start gap-3 py-2">
          <span
            className={cn(
              "w-11 shrink-0 rounded px-1 py-0.5 text-center text-xs font-bold",
              item.status === "out"
                ? "bg-destructive text-destructive-foreground"
                : "border border-warning text-warning",
            )}
          >
            {item.status === "out" ? "OUT" : "LOW"}
          </span>
          <span className="min-w-0">
            <span className="font-medium">{item.name}</span>
            <span className="block text-sm">
              {item.onHand} {item.unit} left
              {item.minimum > 0 && `, reorder at ${item.minimum} ${item.unit}`}
            </span>
            {item.usedIn.length > 0 && (
              <span className="block text-sm text-muted-foreground">
                Used in: {item.usedIn.join(", ")}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function RestockList({
  branchId,
  station,
  compact = false,
}: {
  branchId: string;
  station: RestockStation;
  /** A small button that opens the list, for screens short of room. */
  compact?: boolean;
}) {
  const query = useQuery(listQuery(branchId, station));
  const items = query.data;
  // What the person already pressed OK on. Reopening the screen reminds them again.
  const seen = useRef(new Set<string>());
  const [popup, setPopup] = useState<Item[]>([]);
  const alarm = useAlarm();
  const ring = useRef(alarm);
  ring.current = alarm;

  useEffect(() => {
    if (!items) return;
    const { fresh, keys } = freshItems(items, seen.current);
    seen.current = keys;
    if (fresh.length === 0) return;
    setPopup(fresh);
    ring.current();
  }, [items]);

  if (!items?.length) return null;
  const out = items.filter((item) => item.status === "out").length;
  return (
    <section className={compact ? "" : "rounded-lg border-2 border-warning bg-card p-4"}>
      {compact ? (
        <FormDialog
          title={`To restock (${items.length})`}
          trigger={
            <Button variant="outline" className="h-11 border-destructive bg-card text-destructive">
              ⚠ {out > 0 ? `${out} out of stock` : `${items.length} low`}
            </Button>
          }
        >
          {() => <Rows items={items} />}
        </FormDialog>
      ) : (
        <>
          <h2 className="font-semibold">To restock ({items.length})</h2>
          {/* Scrolls when long, so the orders below stay in reach. */}
          <div className="max-h-44 overflow-y-auto">
            <Rows items={items} />
          </div>
        </>
      )}
      <Dialog open={popup.length > 0} onOpenChange={(open) => !open && setPopup([])}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Stock needed</DialogTitle>
            <DialogDescription>
              These stay on the to-restock list until the manager records new stock.
            </DialogDescription>
          </DialogHeader>
          <Rows items={popup} />
          <Button className="h-12 w-full" onClick={() => setPopup([])}>
            OK
          </Button>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** For the manager: who looks after each item, and when to warn. */
export function RestockSettings({ branchId }: { branchId: string }) {
  return (
    <FormDialog
      title="Restock settings"
      trigger={
        <Button variant="outline" className="h-11 bg-card">
          Restock settings
        </Button>
      }
    >
      {() => <SettingsList branchId={branchId} />}
    </FormDialog>
  );
}

function SettingsList({ branchId }: { branchId: string }) {
  const [search, setSearch] = useState("");
  const query = useQuery(
    queryOptions({
      queryKey: ["restock", "setup", branchId],
      queryFn: async () => setupSchema.parse(await call("restock_setup", { _branch_id: branchId })),
    }),
  );
  if (!query.data) return <p>{query.error?.message ?? "Loading…"}</p>;
  const shown = query.data.filter((item) =>
    item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Choose who looks after each item. “Warn at” is the amount that counts as low.
      </p>
      <SearchBox value={search} onChange={setSearch} placeholder="Item name" />
      {shown.length === 0 && <p>No items found.</p>}
      <ul className="max-h-[55vh] divide-y overflow-y-auto">
        {shown.map((item) => (
          <SettingRow key={item.id} branchId={branchId} item={item} />
        ))}
      </ul>
    </div>
  );
}

const save = (input: { branchId: string; id: string; station: RestockStation; minimum: number }) =>
  call("restock_save", {
    _branch_id: input.branchId,
    _ingredient_id: input.id,
    _station: input.station,
    _minimum: input.minimum,
  });

function SettingRow({ branchId, item }: { branchId: string; item: Setting }) {
  const action = useRecordAction(save);
  const [station, setStation] = useState<RestockStation>(item.handledBy);
  const [minimum, setMinimum] = useState(String(item.minimum));
  return (
    <li className="py-3">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          action
            .mutateAsync({ branchId, id: item.id, station, minimum: Number(minimum) })
            .then(() => toast.success(`${item.name} saved.`))
            .catch((error: Error) => toast.error(error.message));
        }}
      >
        <p className="w-full font-medium">
          {item.name}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {item.onHand} {item.unit} now
          </span>
        </p>
        <label className="text-sm">
          Handled by
          <select
            className="mt-1 block h-11 rounded-md border bg-card px-2 text-base"
            value={station}
            onChange={(event) => setStation(event.target.value as RestockStation)}
          >
            <option value="kitchen">Kitchen</option>
            <option value="counter">Cashier</option>
          </select>
        </label>
        <label className="text-sm">
          Warn at ({item.unit})
          <Input
            className="mt-1 h-11 w-28 bg-card text-base"
            type="number"
            min="0"
            step="any"
            required
            value={minimum}
            onChange={(event) => setMinimum(event.target.value)}
          />
        </label>
        <Button type="submit" className="h-11" disabled={action.isPending}>
          Save
        </Button>
      </form>
    </li>
  );
}
