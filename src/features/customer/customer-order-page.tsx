/** The page a customer opens from the QR code. No login; the database allows only these two calls. */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";

import { FormError, FormField } from "@/components/shared/form-field";
import { SearchBox } from "@/components/shared/search-box";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { chosenOptions } from "@/features/pos/dish-options";
import { OptionButtons } from "@/features/pos/option-buttons";
import { call } from "@/lib/database";
import { pesoExact } from "@/lib/format";

const menuSchema = z.object({
  branch: z.string(),
  items: z.array(
    z.object({
      sizeId: z.string(),
      name: z.string(),
      sizeName: z.string(),
      category: z.string(),
      price: z.number(),
      soldOut: z.boolean(),
      options: z
        .array(
          z.object({
            label: z.string(),
            options: z.array(
              z.object({
                id: z.string(),
                name: z.string(),
                extra: z.number(),
                soldOut: z.boolean(),
              }),
            ),
          }),
        )
        .default([]),
      choices: z
        .array(
          z.object({
            id: z.string(),
            label: z.string(),
            picks: z.number(),
            options: z.array(
              z.object({ sizeId: z.string(), name: z.string(), soldOut: z.boolean() }),
            ),
          }),
        )
        .default([]),
    }),
  ),
});
type Item = z.infer<typeof menuSchema>["items"][number];
/** A line in the customer's basket. Each bundle has its own, so each can have its own flavor. */
interface Basket {
  sizeId: string;
  quantity: number;
  note: string;
  /** Chosen flavors, by choice and position. */
  picks: Record<string, string>;
  /** The answers picked on a single dish. */
  options: string[];
}
const slotsOf = (item: Item) =>
  item.choices.flatMap((choice) =>
    Array.from({ length: choice.picks }, (_, index) => ({
      key: `${choice.id}-${index}`,
      choice,
      label: choice.picks > 1 ? `${choice.label} ${index + 1}` : choice.label,
    })),
  );
const label = (item: Item) =>
  item.sizeName === "Regular" ? item.name : `${item.name} (${item.sizeName})`;

export function CustomerOrderPage({ token, table }: { token: string; table: string }) {
  const menu = useQuery({
    queryKey: ["customer-menu", token],
    queryFn: async () => menuSchema.parse(await call("public_menu", { _token: token })),
    retry: false,
  });
  const [tableNo, setTableNo] = useState(table);
  const [picked, setPicked] = useState<Record<string, Basket>>({});
  const [search, setSearch] = useState("");
  // A new id only after an order goes through, so pressing twice sends it once.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [sent, setSent] = useState(false);
  const send = useMutation({
    mutationFn: () =>
      call("public_order", {
        _token: token,
        _id: id,
        _table_no: tableNo,
        _lines: Object.values(picked).map((line) => ({
          size_id: line.sizeId,
          quantity: line.quantity,
          note: line.note,
          options: line.options,
          choices: Object.entries(line.picks).map(([slot, sizeId]) => ({
            choice_id: slot.slice(0, slot.lastIndexOf("-")),
            size_id: sizeId,
          })),
        })),
      }),
    onSuccess: () => {
      setSent(true);
      setPicked({});
      setId(crypto.randomUUID());
    },
  });

  if (!menu.data) {
    return (
      <main className="p-6 text-center">
        {menu.error ? "Ordering is not available. Please ask our staff." : "Loading…"}
      </main>
    );
  }
  const items = menu.data.items;
  const shown = items.filter((item) =>
    label(item).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const basket = Object.entries(picked).flatMap(([key, line]) => {
    const item = items.find((entry) => entry.sizeId === line.sizeId);
    return item ? [{ key, line, item }] : [];
  });
  const total = basket.reduce(
    (sum, entry) =>
      sum +
      (entry.item.price + chosenOptions(entry.item.options, entry.line.options).extra) *
        entry.line.quantity,
    0,
  );
  const count = (sizeId: string) =>
    basket
      .filter((entry) => entry.line.sizeId === sizeId)
      .reduce((sum, entry) => sum + entry.line.quantity, 0);
  const unchosen = basket.some(
    (entry) =>
      slotsOf(entry.item).some((slot) => !entry.line.picks[slot.key]) ||
      !chosenOptions(entry.item.options, entry.line.options).complete,
  );
  const change = (item: Item, by: number) => {
    setSent(false);
    setPicked((current) => {
      const next = { ...current };
      const own = Object.keys(next).filter((key) => next[key]!.sizeId === item.sizeId);
      // A bundle is added one at a time; other dishes count up on one line.
      const key =
        item.choices.length === 0 && item.options.length === 0
          ? item.sizeId
          : by > 0
            ? crypto.randomUUID()
            : own[own.length - 1]!;
      const quantity = Math.min(20, (next[key]?.quantity ?? 0) + by);
      if (quantity <= 0) delete next[key];
      else {
        next[key] = {
          sizeId: item.sizeId,
          note: "",
          picks: {},
          options: [],
          ...next[key],
          quantity,
        };
      }
      return next;
    });
  };
  const update = (key: string, part: Partial<Basket>) =>
    setPicked((current) => ({ ...current, [key]: { ...current[key]!, ...part } }));

  return (
    <main className="mx-auto max-w-lg space-y-4 p-4 pb-10">
      <h1 className="text-2xl font-semibold">{menu.data.branch}</h1>
      {sent && (
        <p role="status" className="rounded-lg border bg-card p-4 font-medium">
          Your order was sent. Our staff will confirm it at your table.
        </p>
      )}
      <FormField
        label="Table number"
        value={tableNo}
        maxLength={20}
        onChange={(event) => setTableNo(event.target.value)}
      />
      <SearchBox placeholder="Dish name" value={search} onChange={setSearch} />
      {[...new Set(shown.map((item) => item.category))].map((category) => (
        <section key={category}>
          <h2 className="font-semibold">{category}</h2>
          <ul className="divide-y">
            {shown
              .filter((item) => item.category === category)
              .map((item) => (
                <li key={item.sizeId} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    {label(item)}
                    <span className="block text-sm text-muted-foreground">
                      {item.soldOut ? "Sold out" : pesoExact(item.price)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    {count(item.sizeId) > 0 && (
                      <>
                        <Button
                          variant="outline"
                          className="h-11 w-11"
                          aria-label={`Remove one ${label(item)}`}
                          onClick={() => change(item, -1)}
                        >
                          −
                        </Button>
                        <span className="w-6 text-center">{count(item.sizeId)}</span>
                      </>
                    )}
                    <Button
                      className="h-11 w-11"
                      disabled={item.soldOut}
                      aria-label={`Add ${label(item)}`}
                      onClick={() => change(item, 1)}
                    >
                      +
                    </Button>
                  </span>
                </li>
              ))}
          </ul>
        </section>
      ))}
      {basket.length > 0 && (
        <section className="space-y-3 rounded-lg border-2 bg-card p-4">
          <h2 className="font-semibold">Your order</h2>
          {basket.map(({ key, line, item }) => (
            <div key={key} className="space-y-2">
              {item.options.length > 0 && (
                <>
                  <p className="font-medium">{label(item)}</p>
                  <OptionButtons
                    groups={item.options}
                    chosen={line.options}
                    onChange={(options) => update(key, { options })}
                  />
                </>
              )}
              {slotsOf(item).map((slot) => (
                <SelectField
                  key={slot.key}
                  label={`${label(item)}: ${slot.label}`}
                  placeholder="Choose"
                  value={line.picks[slot.key] ?? ""}
                  options={slot.choice.options
                    .filter((option) => !option.soldOut)
                    .map((option) => ({ value: option.sizeId, label: option.name }))}
                  onChange={(value) => update(key, { picks: { ...line.picks, [slot.key]: value } })}
                />
              ))}
              <FormField
                label={`${line.quantity} x ${label(item)}: note (optional)`}
                value={line.note}
                maxLength={100}
                onChange={(event) => update(key, { note: event.target.value })}
              />
            </div>
          ))}
          <p className="flex justify-between text-lg font-semibold">
            <span>Estimated total</span>
            <span>{pesoExact(total)}</span>
          </p>
          <FormError message={send.error?.message ?? null} />
          <Button
            className="h-12 w-full"
            disabled={send.isPending || tableNo.trim() === "" || unchosen}
            onClick={() => send.mutate()}
          >
            {send.isPending ? "Sending…" : "Send order"}
          </Button>
        </section>
      )}
    </main>
  );
}
