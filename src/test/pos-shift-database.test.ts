// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, expect, it } from "vitest";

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

let meal: string;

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
    delete from public.pos_payments; delete from public.pos_cancellations; delete from public.pos_warnings;
    delete from public.pos_order_lines; delete from public.pos_orders; delete from public.pos_settings;
    delete from public.pos_cash_outs; delete from public.pos_shifts;
    set session_replication_role = origin;
  `);
});

async function order(servings: number, type = "dine_in") {
  const id = randomUUID();
  const lines = Array.from({ length: servings }, () => ({ id: randomUUID(), size_id: meal }));
  await call("cashier", "save_pos_order", id, BRUNCH, type, "4", lines, "{}");
  return { id, lines: lines.map((line) => line.id) };
}

const pay = (id: string, parts: unknown[], expected: number, cards: unknown[] = []) =>
  call<{ total: number; change: number }>(
    "cashier",
    "pay_pos_order_parts",
    id,
    JSON.stringify(parts),
    cards,
    expected,
  );
const cash = (amount: number, received = amount) => ({ method: "cash", amount, received });

const other = (method: string, amount: number, reference = "REF-1") => ({
  method,
  amount,
  reference,
});

interface Shift {
  id: string;
  openingCash: number;
  cashSales: number;
  refunds: number;
  cashOut: number;
  expected: number;
}
const open = async (amount: number) => {
  const id = randomUUID();
  await call("cashier", "open_pos_shift", id, BRUNCH, amount);
  return id;
};
const shift = () => call<Shift | null>("cashier", "get_pos_shift", BRUNCH);
const takeOut = (id: string, amount: number, reason: string) =>
  call("cashier", "add_pos_cash_out", randomUUID(), id, amount, reason);
const close = (id: string, counted: number, seen: number, note = "") =>
  call("cashier", "close_pos_shift", id, counted, seen, note);

it("takes no payment until a shift is open", async () => {
  const { id } = await order(1);
  await expect(pay(id, [cash(100)], 100)).rejects.toThrow("shift_required");
  await open(500);
  await expect(pay(id, [cash(100)], 100)).resolves.toMatchObject({ total: 100 });
});

it("allows one open shift at a time", async () => {
  await open(500);
  await expect(open(200)).rejects.toThrow("shift_open");
});

it("works out the cash that should be in the drawer", async () => {
  const id = await open(500);
  const paid = await order(2);
  await pay(paid.id, [cash(150, 200), other("gcash", 50)], 200);
  await takeOut(id, 120, "Ice");
  expect(await shift()).toMatchObject({
    openingCash: 500,
    cashSales: 150,
    cashOut: 120,
    refunds: 0,
    expected: 530,
  });
});

it("takes an approved refund out of the drawer", async () => {
  await open(500);
  const paid = await order(2);
  await pay(paid.id, [cash(200)], 200);
  const request = randomUUID();
  await call("cashier", "request_pos_cancel", request, paid.id, [paid.lines[0]], "Wrong dish");
  await call("manager", "review_pos_cancel", request, true, true, "");
  expect(await shift()).toMatchObject({ refunds: 100, expected: 600 });
});

it("needs an open shift to give a refund", async () => {
  const id = await open(0);
  const paid = await order(2);
  await pay(paid.id, [cash(200)], 200);
  await close(id, 200, 200);
  const request = randomUUID();
  await call("cashier", "request_pos_cancel", request, paid.id, [paid.lines[0]], "Wrong dish");
  await expect(call("manager", "review_pos_cancel", request, true, true, "")).rejects.toThrow(
    "shift_required",
  );
});

it("will not take out more than the drawer holds", async () => {
  const id = await open(100);
  await expect(takeOut(id, 101, "Gas")).rejects.toThrow("cash_out_too_big");
  await expect(takeOut(id, 0, "Gas")).rejects.toThrow("amount_required");
  await expect(takeOut(id, 10, "")).rejects.toThrow("reason_required");
});

it("asks why when the count does not match, then frees the drawer", async () => {
  const id = await open(500);
  await expect(close(id, 480, 500)).rejects.toThrow("reason_required");
  await expect(close(id, 500, 400)).rejects.toThrow("shift_changed");
  await close(id, 480, 500, "Wrong change given");
  expect(await shift()).toBeNull();
  await expect(takeOut(id, 10, "Ice")).rejects.toThrow("shift_closed");
  await expect(open(480)).resolves.toBeTruthy();
});

it("reports the day to a manager only", async () => {
  const id = await open(500);
  const paid = await order(2);
  await pay(paid.id, [cash(150), other("maya", 50)], 200);
  await takeOut(id, 20, "Ice");
  await close(id, 620, 630, "Short ten");
  const { rows } = await db.query<{ day: string }>("select public.manila_today()::text as day");
  const day = rows[0];
  const report = await call<Record<string, unknown>>(
    "manager",
    "pos_daily_report",
    BRUNCH,
    day!.day,
  );
  expect(report).toMatchObject({
    orders: 1,
    sales: 200,
    cash: 150,
    maya: 50,
    gcash: 0,
    cashOut: 20,
    refunds: 0,
    cashOuts: [{ amount: 20, reason: "Ice" }],
    shifts: [{ openingCash: 500, expected: 630, counted: 620, difference: -10, note: "Short ten" }],
  });
  await expect(call("cashier", "pos_daily_report", BRUNCH, day!.day)).rejects.toThrow(
    "not_allowed",
  );
});

it("keeps the kitchen away from the drawer", async () => {
  await expect(call("kitchen", "open_pos_shift", randomUUID(), BRUNCH, 100)).rejects.toThrow(
    "not_allowed",
  );
});
