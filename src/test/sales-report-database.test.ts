// @vitest-environment node
import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, expect, it } from "vitest";

import { BRUNCH, createTestDatabase, people, RESTAURANT, runAs, type Person } from "./database";

let db: PGlite;
let size: string;

const read = async (person: Person, from: string, to: string) => {
  const [row] = await runAs<{ result: Record<string, unknown> }>(
    db,
    person,
    "select public.pos_sales_report($1, $2, $3) as result",
    [BRUNCH, from, to],
  );
  return row!.result;
};

/** A paid order written straight in, with its lines. `at` is Manila time. */
async function sale(at: string, by: string, total: number, lines: number, method = "cash") {
  const id = randomUUID();
  await db.query(
    "insert into public.pos_orders (id, branch_id, order_type, table_no, status, created_by, paid_by, paid_at, payment_method, total, vat, discount, received) values ($1,$2,'dine_in','1','paid',$3,$3,$4::timestamp at time zone 'Asia/Manila',$5,$6,0,10,$6)",
    [id, BRUNCH, by, at, method, total],
  );
  await db.query(
    "insert into public.pos_payments (order_id, branch_id, method, amount) values ($1,$2,$3,$4)",
    [id, BRUNCH, method, total],
  );
  for (let i = 0; i < lines; i++) {
    await db.query(
      "insert into public.pos_order_lines (id, order_id, branch_id, size_id, price, amount, is_combo) values ($1,$2,$3,$4,50,50,false)",
      [randomUUID(), id, BRUNCH, size],
    );
  }
}

beforeAll(async () => {
  db = await createTestDatabase();
  const category = randomUUID();
  await db.query(
    "insert into public.menu_categories (id, restaurant_id, name) values ($1,$2,'Meals')",
    [category, RESTAURANT],
  );
  const item = randomUUID();
  size = randomUUID();
  await db.query(
    "insert into public.menu_items (id, restaurant_id, category_id, kind, name, code, dine_in, takeout) values ($1,$2,$3,'dish','Adobo','MI-1',true,true)",
    [item, RESTAURANT, category],
  );
  await db.query(
    "insert into public.menu_item_sizes (id, menu_item_id, name, position) values ($1,$2,'Regular',0)",
    [size, item],
  );
  await db.exec("set session_replication_role = replica");
  await sale("2026-12-01 10:00", people.cashier, 100, 2);
  await sale("2026-12-01 23:30", people.cashier, 50, 1, "gcash");
  await sale("2026-12-03 00:15", people.manager, 200, 4);
  await sale("2026-11-30 23:59", people.cashier, 999, 1);
  await db.exec("set session_replication_role = origin");
}, 60_000);

it("totals the sales of a period by day, payment, dish and cashier", async () => {
  const report = await read("manager", "2026-12-01", "2026-12-03");
  expect(report).toMatchObject({
    orders: 3,
    sales: 350,
    discount: 30,
    refunds: 0,
    cancelled: 0,
    cash: 300,
    gcash: 50,
    maya: 0,
    qrph: 0,
    card: 0,
  });
  expect(report["days"]).toEqual([
    { date: "2026-12-01", orders: 2, sales: 150 },
    { date: "2026-12-02", orders: 0, sales: 0 },
    { date: "2026-12-03", orders: 1, sales: 200 },
  ]);
  expect(report["items"]).toEqual([{ name: "Adobo", quantity: 7, amount: 350 }]);
  expect(report["cashiers"]).toEqual([
    { name: expect.any(String), orders: 1, sales: 200 },
    { name: expect.any(String), orders: 2, sales: 150 },
  ]);
});

it("is empty for a period without sales", async () => {
  const report = await read("owner", "2020-01-01", "2020-01-02");
  expect(report).toMatchObject({ orders: 0, sales: 0, items: [], cashiers: [] });
});

it("refuses a cashier and more than a year", async () => {
  await expect(read("cashier", "2026-12-01", "2026-12-03")).rejects.toThrow("not_allowed");
  await expect(read("manager", "2025-01-01", "2027-01-01")).rejects.toThrow("date_range");
});
