/** The page a customer opens from the QR code. No login; the database allows only these two calls. */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";

import { FormError, FormField } from "@/components/shared/form-field";
import { SearchBox } from "@/components/shared/search-box";
import { Button } from "@/components/ui/button";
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
    }),
  ),
});
type Item = z.infer<typeof menuSchema>["items"][number];
const label = (item: Item) =>
  item.sizeName === "Regular" ? item.name : `${item.name} (${item.sizeName})`;

export function CustomerOrderPage({ token, table }: { token: string; table: string }) {
  const menu = useQuery({
    queryKey: ["customer-menu", token],
    queryFn: async () => menuSchema.parse(await call("public_menu", { _token: token })),
    retry: false,
  });
  const [tableNo, setTableNo] = useState(table);
  const [picked, setPicked] = useState<Record<string, { quantity: number; note: string }>>({});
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
        _lines: Object.entries(picked).map(([sizeId, line]) => ({
          size_id: sizeId,
          quantity: line.quantity,
          note: line.note,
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
  const chosen = items.filter((item) => picked[item.sizeId]);
  const total = chosen.reduce((sum, item) => sum + item.price * picked[item.sizeId]!.quantity, 0);
  const change = (sizeId: string, by: number) => {
    setSent(false);
    setPicked((current) => {
      const next = { ...current };
      const quantity = Math.min(20, (next[sizeId]?.quantity ?? 0) + by);
      if (quantity <= 0) delete next[sizeId];
      else next[sizeId] = { note: next[sizeId]?.note ?? "", quantity };
      return next;
    });
  };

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
                    {picked[item.sizeId] && (
                      <>
                        <Button
                          variant="outline"
                          className="h-11 w-11"
                          aria-label={`Remove one ${label(item)}`}
                          onClick={() => change(item.sizeId, -1)}
                        >
                          −
                        </Button>
                        <span className="w-6 text-center">{picked[item.sizeId]!.quantity}</span>
                      </>
                    )}
                    <Button
                      className="h-11 w-11"
                      disabled={item.soldOut}
                      aria-label={`Add ${label(item)}`}
                      onClick={() => change(item.sizeId, 1)}
                    >
                      +
                    </Button>
                  </span>
                </li>
              ))}
          </ul>
        </section>
      ))}
      {chosen.length > 0 && (
        <section className="space-y-3 rounded-lg border-2 bg-card p-4">
          <h2 className="font-semibold">Your order</h2>
          {chosen.map((item) => (
            <FormField
              key={item.sizeId}
              label={`${picked[item.sizeId]!.quantity} x ${label(item)}: note (optional)`}
              value={picked[item.sizeId]!.note}
              maxLength={100}
              onChange={(event) =>
                setPicked({
                  ...picked,
                  [item.sizeId]: { ...picked[item.sizeId]!, note: event.target.value },
                })
              }
            />
          ))}
          <p className="flex justify-between text-lg font-semibold">
            <span>Estimated total</span>
            <span>{pesoExact(total)}</span>
          </p>
          <FormError message={send.error?.message ?? null} />
          <Button
            className="h-12 w-full"
            disabled={send.isPending || tableNo.trim() === ""}
            onClick={() => send.mutate()}
          >
            {send.isPending ? "Sending…" : "Send order"}
          </Button>
        </section>
      )}
    </main>
  );
}
