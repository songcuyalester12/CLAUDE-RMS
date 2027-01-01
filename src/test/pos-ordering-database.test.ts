// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, RESTAURANT, runAs, type Person } from "./database";

let db: PGlite;

async function call<T = null>(person: Person | "anonymous", name: string, ...args: unknown[]) {
  const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as result`;
  const values = args.map((arg) =>
    typeof arg === "object" && arg !== null && !(Array.isArray(arg) && typeof arg[0] === "string")
      ? JSON.stringify(arg)
      : arg,
  );
  const [row] = await runAs<{ result: T }>(db, person, sql, values);
  return row!.result;
}

let meal: string;
let rice: string;

async function dish(category: string, name: string, kind = "dish") {
  const id = randomUUID();
  const size = randomUUID();
  await call(
    "owner",
    "save_menu_item",
    id,
    {
      restaurant_id: RESTAURANT,
      kind,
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
    { size_id: size, price: kind === "add_on" ? 20 : 100, regular_price: null },
  ]);
  return size;
}

beforeAll(async () => {
  db = await createTestDatabase();
  const category = randomUUID();
  await call("owner", "save_menu_category", category, RESTAURANT, "Meals", true);
  meal = await dish(category, "Adobo");
  rice = await dish(category, "Extra Rice", "add_on");
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    set session_replication_role = replica;
    delete from public.pos_requests; delete from public.pos_sold_out; delete from public.pos_settings;
    delete from public.pos_payments; delete from public.pos_cancellations; delete from public.pos_warnings;
    delete from public.pos_order_lines; delete from public.pos_orders;
    set session_replication_role = origin;
  `);
});

type Line = { id: string; size_id: string; note?: string; parent_id?: string };
const line = (size = meal, extra: Partial<Line> = {}): Line => ({
  id: randomUUID(),
  size_id: size,
  ...extra,
});
async function order(lines: Line[], type = "dine_in", table = "4") {
  const id = randomUUID();
  await save(id, lines, type, table);
  return id;
}
const save = (id: string, lines: Line[], type = "dine_in", table = "4") =>
  call("cashier", "save_pos_order", id, BRUNCH, type, table, lines, "{}");
const send = (id: string) => call("cashier", "send_pos_order", id);

interface View {
  status: string;
  orderType: string;
  customerName: string | null;
  lines: { id: string; note: string | null; parentId: string | null }[];
}
const view = (id: string) => call<View>("cashier", "get_pos_order", id);
const board = () =>
  call<{ tickets: { lines: { name: string; note: string | null; forDish: string | null }[] }[] }>(
    "kitchen",
    "kitchen_board",
    BRUNCH,
  );

describe("kitchen notes and extras", () => {
  it("shows the note and which dish an extra belongs to", async () => {
    const main = line(meal, { note: " No onions " });
    const id = await order([main, line(rice, { parent_id: main.id })]);
    await send(id);
    expect((await board()).tickets[0]!.lines).toEqual([
      expect.objectContaining({ name: "Adobo", note: "No onions", forDish: null }),
      expect.objectContaining({ name: "Extra Rice", note: null, forDish: "Adobo" }),
    ]);
  });

  it("changes a note only before the dish is sent", async () => {
    const main = line();
    const id = await order([main]);
    await save(id, [{ ...main, note: "Spicy" }]);
    expect((await view(id)).lines[0]!.note).toBe("Spicy");
    await send(id);
    await save(id, [{ ...main, note: "Mild" }]);
    expect((await view(id)).lines[0]!.note).toBe("Spicy");
  });

  it("takes an unsent extra off together with its dish", async () => {
    const main = line();
    const id = await order([main, line(rice, { parent_id: main.id })]);
    await call("cashier", "save_pos_order", id, BRUNCH, "dine_in", "4", [], `{${main.id}}`);
    expect((await view(id)).lines).toEqual([]);
  });
});

describe("merging tables", () => {
  it("moves every dish to the other bill and closes the empty one", async () => {
    const from = await order([line()], "dine_in", "1");
    await send(from);
    const into = await order([line()], "dine_in", "2");
    await call("cashier", "merge_pos_orders", from, into);
    expect((await view(into)).lines).toHaveLength(2);
    expect((await view(from)).status).toBe("cancelled");
  });

  it("refuses to merge an order with itself or a takeout with a table", async () => {
    const dine = await order([line()]);
    const out = await order([line()], "takeout", "");
    await expect(call("cashier", "merge_pos_orders", dine, dine)).rejects.toThrow("not_found");
    await expect(call("cashier", "merge_pos_orders", dine, out)).rejects.toThrow("merge_type");
  });
});

describe("sold out", () => {
  it("stops new orders of that dish until it is back", async () => {
    await expect(call("kitchen", "set_pos_sold_out", BRUNCH, meal, true)).resolves.toBeDefined();
    const menu = await call<{ sizeId: string; soldOut: boolean }[]>("cashier", "pos_menu", BRUNCH);
    expect(menu.find((item) => item.sizeId === meal)!.soldOut).toBe(true);
    await expect(order([line()])).rejects.toThrow("sold_out");
    await call("cashier", "set_pos_sold_out", BRUNCH, meal, false);
    await expect(order([line()])).resolves.toBeDefined();
  });
});

describe("table map", () => {
  it("keeps the number of tables a manager sets", async () => {
    await expect(call("cashier", "set_pos_table_count", BRUNCH, 12)).rejects.toThrow("not_allowed");
    await call("manager", "set_pos_table_count", BRUNCH, 12);
    expect(await call("cashier", "pos_setup", BRUNCH)).toMatchObject({
      tableCount: 12,
      qrToken: null,
    });
  });
});

describe("delivery", () => {
  it("needs the customer's name, phone and address before the kitchen gets it", async () => {
    const id = await order([line()], "delivery", "");
    await expect(send(id)).rejects.toThrow("delivery_details");
    await call("cashier", "set_pos_delivery", id, "Ana Reyes", "0917 000 0000", "12 Rizal St", "");
    await send(id);
    expect(await view(id)).toMatchObject({ orderType: "delivery", customerName: "Ana Reyes" });
  });
});

describe("customer QR ordering", () => {
  const turnOn = () => call<string>("manager", "set_pos_qr", BRUNCH, true);
  const ask = (token: string, id: string = randomUUID(), table = "7", quantity = 2) =>
    call("anonymous", "public_order", token, id, table, [
      { size_id: meal, quantity, note: "Less salt" },
    ]);
  const waiting = () =>
    call<{ id: string; tableNo: string; items: string[] }[]>(
      "cashier",
      "pos_requests_list",
      BRUNCH,
    );

  it("is off until a manager turns it on, and a wrong link shows nothing", async () => {
    await expect(ask(randomUUID())).rejects.toThrow("qr_off");
    await expect(call("cashier", "set_pos_qr", BRUNCH, true)).rejects.toThrow("not_allowed");
    const token = await turnOn();
    const menu = await call<{ items: unknown[] }>("anonymous", "public_menu", token);
    expect(menu.items).toHaveLength(2);
    await call("manager", "set_pos_qr", BRUNCH, false);
    await expect(call("anonymous", "public_menu", token)).rejects.toThrow("qr_off");
  });

  it("reaches the kitchen only after staff accept it", async () => {
    const token = await turnOn();
    const id = randomUUID();
    await ask(token, id);
    await ask(token, id); // the same press twice
    expect(await waiting()).toMatchObject([{ tableNo: "7", items: ["2 x Adobo (Less salt)"] }]);
    expect((await board()).tickets).toEqual([]);
    const orderId = await call<string>("cashier", "accept_pos_request", id);
    expect((await view(orderId)).lines).toHaveLength(2);
    expect(await waiting()).toEqual([]);
    await expect(call("cashier", "accept_pos_request", id)).rejects.toThrow("already_reviewed");
  });

  it("limits size and how many can wait for one table", async () => {
    const token = await turnOn();
    await expect(ask(token, randomUUID(), "7", 100)).rejects.toThrow("order_too_big");
    await expect(ask(token, randomUUID(), " ")).rejects.toThrow("table_required");
    await ask(token);
    await ask(token);
    await ask(token);
    await expect(ask(token)).rejects.toThrow("too_many_waiting");
  });

  it("gives a customer nothing else", async () => {
    await expect(call("anonymous", "pos_menu", BRUNCH)).rejects.toThrow("permission denied");
    await expect(runAs(db, "anonymous", "select * from public.pos_requests")).rejects.toThrow(
      "permission denied",
    );
  });
});
