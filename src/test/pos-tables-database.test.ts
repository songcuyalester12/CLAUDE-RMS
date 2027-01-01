// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, RESTAURANT, runAs, type Person } from "./database";

let db: PGlite;
let meal: string;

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

interface Floor {
  tables: {
    id: string;
    name: string;
    seated: boolean;
    booking: { id: string; name: string; held: boolean } | null;
  }[];
  upcoming: { id: string; tableName: string; name: string }[];
}
const floor = () => call<Floor>("cashier", "pos_floor", BRUNCH);
const table = async (name: string) => (await floor()).tables.find((t) => t.name === name)!;

async function addTable(name: string) {
  const id = randomUUID();
  await call("manager", "add_pos_table", BRUNCH, id, name);
  return id;
}

async function order(tableName: string) {
  const id = randomUUID();
  await call(
    "cashier",
    "save_pos_order",
    id,
    BRUNCH,
    "dine_in",
    tableName,
    [{ id: randomUUID(), size_id: meal }],
    "{}",
  );
  return id;
}

/** What paying does to an order, without a shift and money. */
const paid = (id: string) =>
  db.query("update public.pos_orders set status = 'paid', paid_at = now() where id = $1", [id]);

/** A time this many minutes from now. */
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

async function book(tableId: string, minutes: number, name = "Maria") {
  const id = randomUUID();
  await call("cashier", "book_pos_table", id, tableId, name, "0917", 4, inMinutes(minutes), "");
  return id;
}

const left = (name: string) => call("cashier", "pos_customer_left", BRUNCH, name);

beforeAll(async () => {
  db = await createTestDatabase();
  const category = randomUUID();
  await call("owner", "save_menu_category", category, RESTAURANT, "Meals", true);
  const item = randomUUID();
  meal = randomUUID();
  await call(
    "owner",
    "save_menu_item",
    item,
    {
      restaurant_id: RESTAURANT,
      kind: "dish",
      category_id: category,
      name: "Adobo",
      dine_in: true,
      takeout: true,
    },
    [{ id: meal, name: "Regular" }],
    [{ branch_id: BRUNCH, status: "active" }],
    "{}",
    [],
  );
  await call("owner", "request_menu_prices", randomUUID(), item, BRUNCH, "New price", [
    { size_id: meal, price: 100, regular_price: null },
  ]);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    set session_replication_role = replica;
    delete from public.pos_reservations; delete from public.pos_tables;
    delete from public.pos_warnings; delete from public.pos_order_lines; delete from public.pos_orders;
    set session_replication_role = origin;
  `);
});

describe("table names", () => {
  it("lets a manager add, rename and remove tables", async () => {
    await expect(call("cashier", "add_pos_table", BRUNCH, randomUUID(), "A")).rejects.toThrow(
      "not_allowed",
    );
    const id = await addTable("Window 1");
    await call("manager", "rename_pos_table", id, "Patio");
    expect((await floor()).tables.map((t) => t.name)).toEqual(["Patio"]);
    await call("manager", "remove_pos_table", id);
    expect((await floor()).tables).toEqual([]);
  });

  it("refuses two tables with the same name, or no name", async () => {
    await addTable("Patio");
    await expect(addTable(" patio ")).rejects.toThrow("table_name_taken");
    await expect(addTable("  ")).rejects.toThrow("table_name");
  });

  it("carries an order along when its table is renamed", async () => {
    const id = await addTable("A");
    await order("A");
    await call("manager", "rename_pos_table", id, "B");
    expect((await table("B")).seated).toBe(true);
  });
});

describe("customer left", () => {
  it("keeps a paid table busy until the customer leaves", async () => {
    await addTable("A");
    await paid(await order("A"));
    expect((await table("A")).seated).toBe(true);
    await left("A");
    expect((await table("A")).seated).toBe(false);
  });

  it("does not free a table that has not paid", async () => {
    await addTable("A");
    await order("A");
    await expect(left("A")).rejects.toThrow("table_unpaid");
  });
});

describe("bookings", () => {
  it("holds the table from two hours before", async () => {
    const id = await addTable("A");
    await book(id, 180);
    expect((await table("A")).booking).toMatchObject({ name: "Maria", held: false });
    await expect(order("A")).resolves.toBeDefined();
    await db.exec("delete from public.pos_order_lines; delete from public.pos_orders;");
    await db.query("update public.pos_reservations set at = $1", [inMinutes(60)]);
    expect((await table("A")).booking).toMatchObject({ held: true });
    await expect(order("A")).rejects.toThrow("table_reserved");
  });

  it("refuses a second booking within two hours, and one in the past", async () => {
    const id = await addTable("A");
    await book(id, 300);
    await expect(book(id, 360, "Ben")).rejects.toThrow("table_booked");
    await expect(book(id, -60, "Ben")).rejects.toThrow("booking_past");
    await expect(book(id, 600, "Ben")).resolves.toBeDefined();
    expect((await floor()).upcoming.map((b) => b.name)).toEqual(["Maria", "Ben"]);
  });

  it("stays busy from arrival until the customer leaves", async () => {
    const booking = await book(await addTable("A"), 30);
    await call("cashier", "seat_pos_booking", booking);
    expect(await table("A")).toMatchObject({ seated: true, booking: null });
    await paid(await order("A"));
    await left("A");
    expect((await table("A")).seated).toBe(false);
  });

  it("does not seat a booking while others are still at the table", async () => {
    const id = await addTable("A");
    await order("A");
    const booking = await book(id, 30);
    await expect(call("cashier", "seat_pos_booking", booking)).rejects.toThrow("table_busy");
  });

  it("frees the table when a booking is cancelled", async () => {
    const booking = await book(await addTable("A"), 30);
    await call("cashier", "cancel_pos_booking", booking);
    expect((await table("A")).booking).toBeNull();
    await expect(order("A")).resolves.toBeDefined();
  });

  it("will not remove a table with a booking", async () => {
    const id = await addTable("A");
    await book(id, 600);
    await expect(call("manager", "remove_pos_table", id)).rejects.toThrow("table_in_use");
  });
});
