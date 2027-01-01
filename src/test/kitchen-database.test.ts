// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, RESTAURANT, runAs, type Person } from "./database";

let db: PGlite;

async function call<T = null>(person: Person, name: string, ...args: unknown[]) {
  const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as result`;
  const values = args.map((arg) =>
    typeof arg === "object" && arg !== null && !(Array.isArray(arg) && typeof arg[0] === "string")
      ? JSON.stringify(arg)
      : arg,
  );
  const [row] = await runAs<{ result: T }>(db, person, sql, values);
  return row!.result;
}

interface Board {
  tickets: {
    orderId: string;
    tableNo: string | null;
    lines: { id: string; name: string; station: string; ready: boolean; cancelled: boolean }[];
  }[];
  recent: { id: string; name: string }[];
  today: { count: number; averageMinutes: number | null; longestMinutes: number | null };
}

let meal: string;
let drink: string;
let fee: string;
let drinksCategory: string;

async function dish(category: string, name: string) {
  const id = randomUUID();
  const size = randomUUID();
  await call(
    "owner",
    "save_menu_item",
    id,
    {
      restaurant_id: RESTAURANT,
      kind: "dish",
      category_id: category,
      name,
      dine_in: true,
      takeout: true,
    },
    [{ id: size, name: "Regular" }],
    [{ branch_id: BRUNCH, status: "active" }],
    "{}",
    [],
  );
  await call("owner", "request_menu_prices", randomUUID(), id, BRUNCH, "New price", [
    { size_id: size, price: 100, regular_price: null },
  ]);
  return size;
}

async function category(name: string) {
  const id = randomUUID();
  await call("owner", "save_menu_category", id, RESTAURANT, name, true);
  return id;
}

async function order(...sizes: string[]) {
  const id = randomUUID();
  const lines = sizes.map((size) => ({ id: randomUUID(), size_id: size }));
  await call("cashier", "save_pos_order", id, BRUNCH, "dine_in", "4", lines, "{}");
  return { id, lines: lines.map((line) => line.id) };
}
const send = (id: string) => call("cashier", "send_pos_order", id);
const board = (person: Person = "kitchen") => call<Board>(person, "kitchen_board", BRUNCH);
const ready = (ids: string[], value = true, person: Person = "kitchen") =>
  call(person, "kitchen_set_ready", BRUNCH, `{${ids.join(",")}}`, value);

beforeAll(async () => {
  db = await createTestDatabase();
  meal = await dish(await category("Meals"), "Adobo");
  drinksCategory = await category("Soda");
  drink = await dish(drinksCategory, "Sprite");
  fee = await dish(await category("Delivery Fee"), "Delivery Fee @15");
  await call("owner", "set_category_station", drinksCategory, "drinks");
  await db.query("update public.menu_categories set station = 'none' where name = 'Delivery Fee'");
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    set session_replication_role = replica;
    delete from public.pos_cancellations; delete from public.pos_warnings;
    delete from public.pos_order_lines; delete from public.pos_orders;
    set session_replication_role = origin;
  `);
});

describe("kitchen board", () => {
  it("shows only sent dishes the kitchen or bar makes, oldest order first", async () => {
    const first = await order(meal, fee);
    await order(meal); // never sent
    const second = await order(drink);
    await send(first.id);
    await send(second.id);
    const seen = await board();
    expect(seen.tickets.map((t) => t.orderId)).toEqual([first.id, second.id]);
    expect(seen.tickets[0]!.lines).toMatchObject([
      { name: "Adobo", station: "food", ready: false, cancelled: false },
    ]);
    expect(seen.tickets[0]!.tableNo).toBe("4");
    expect(seen.tickets[1]!.lines[0]!.station).toBe("drinks");
  });

  it("takes a ready dish off, lets it be undone, and times it", async () => {
    const one = await order(meal, meal);
    await send(one.id);
    await ready([one.lines[0]!]);
    await db.query(
      "update public.pos_order_lines set sent_at = ready_at - interval '6 minutes' where id = $1",
      [one.lines[0]],
    );
    let seen = await board();
    expect(seen.tickets[0]!.lines.map((l) => l.ready)).toEqual([true, false]);
    expect(seen.today).toEqual({ count: 1, averageMinutes: 6, longestMinutes: 6 });

    await ready([one.lines[1]!]);
    seen = await board();
    expect(seen.tickets).toEqual([]);
    expect(seen.recent.map((l) => l.id).sort()).toEqual([...one.lines].sort());

    await ready([one.lines[1]!], false);
    seen = await board();
    expect(seen.tickets[0]!.lines.map((l) => l.ready)).toEqual([true, false]);
    expect(seen.today.count).toBe(1);
  });

  it("keeps a cancelled dish marked until the cook acknowledges it, and never times it", async () => {
    const one = await order(meal);
    await send(one.id);
    const request = randomUUID();
    await call("cashier", "request_pos_cancel", request, one.id, `{${one.lines[0]}}`, "Changed");
    await call("manager", "review_pos_cancel", request, true, false, null);
    expect((await board()).tickets[0]!.lines[0]!.cancelled).toBe(true);
    await ready(one.lines);
    const seen = await board();
    expect(seen.tickets).toEqual([]);
    expect(seen.recent).toEqual([]);
    expect(seen.today.count).toBe(0);
  });

  it("tells the point of sale which dishes are ready", async () => {
    const one = await order(meal, meal);
    await send(one.id);
    await ready([one.lines[0]!]);
    const view = await call<{ lines: { ready: boolean }[] }>("cashier", "get_pos_order", one.id);
    expect(view.lines.map((l) => l.ready)).toEqual([true, false]);
    const list = await call<{ ready: number }[]>("cashier", "pos_order_list", BRUNCH);
    expect(list[0]!.ready).toBe(1);
  });

  it("is only for the kitchen, managers and the owner", async () => {
    await expect(board("manager")).resolves.toBeDefined();
    await expect(board("cashier")).rejects.toThrow("not_allowed");
    await expect(board("otherManager")).rejects.toThrow("not_allowed");
    await expect(ready([randomUUID()], true, "cashier")).rejects.toThrow("not_allowed");
    await expect(call("kitchen", "set_category_station", drinksCategory, "food")).rejects.toThrow(
      "not_allowed",
    );
  });
});
